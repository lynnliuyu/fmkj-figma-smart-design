import * as THREE from 'three';
import type { CompiledFloorPlan } from '../core/types';
import {
  evaluateFirstPersonTour,
  resolveFirstPersonTourScript,
  type FirstPersonTourHudSnapshot,
  type FirstPersonTourPose,
  type FirstPersonTourScript,
  type FirstPersonTourSmartCueKey,
  type FirstPersonTourStatus,
} from '../smart/firstPersonTour';
import {
  FirstPersonFreeWalkController,
  type FirstPersonRoomJumpId,
} from './firstPersonFreeWalk';

export interface SavedCameraSnapshot {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
  near: number;
}

export type FirstPersonTourMode = 'story' | 'freewalk';

export type FirstPersonTourAction =
  | 'start'
  | 'pause'
  | 'resume'
  | 'stop'
  | 'restart'
  | 'jump'
  | 'seek'
  | 'set_mode'
  | 'jump_room';

export interface FirstPersonTourControlPayload {
  action: FirstPersonTourAction;
  actIndex?: number;
  timeSec?: number;
  mode?: FirstPersonTourMode;
  roomId?: FirstPersonRoomJumpId;
}

export interface FirstPersonTourRuntimeCallbacks {
  onHudChange: (hud: FirstPersonTourHudSnapshot) => void;
  onTriggerActSmartState: (cueKey: FirstPersonTourSmartCueKey, actIndex: number) => void;
  onEnterTour: () => void;
  onExitTour: () => void;
}

/** 供 4080 高帧率直录脚本轮询的只读第一人称漫游状态快照（window.__EEVEE_FP_TOUR_STATE__） */
export interface EeveeFirstPersonTourGlobalState {
  active: boolean;
  actIndex: number;
  progress: number;
  done: boolean;
  elapsedSec: number;
  durationSec: number;
  status: FirstPersonTourStatus;
  mode: FirstPersonTourMode;
  fpClean: boolean;
}

/**
 * 16:9 横屏与 9:16 竖屏自适应垂直 FOV：
 * - 横屏（aspect >= 1.1）完全保持原始设计 FOV 零改动；
 * - 竖屏（如 9:16 = 0.5625）适度扩宽垂直 FOV（上限 78°），保证室内空间宽敞不挤、无鱼眼畸变。
 */
export function computeAdaptiveFirstPersonFov(baseFovDeg: number, viewportAspect: number): number {
  if (!Number.isFinite(viewportAspect) || viewportAspect <= 0 || viewportAspect >= 1.1) {
    return baseFovDeg;
  }
  const safeAspect = Math.max(0.45, viewportAspect);
  const baseRad = (baseFovDeg * Math.PI) / 180;
  const targetHalfHorizTan = Math.tan(baseRad * 0.5) * 1.15;
  const adaptedRad = 2 * Math.atan(targetHalfHorizTan / safeAspect);
  const adaptedDeg = (adaptedRad * 180) / Math.PI;
  return Math.max(baseFovDeg, Math.min(78, Number(adaptedDeg.toFixed(2))));
}

/** 同步只读状态到 window.__EEVEE_FP_TOUR_STATE__（无副作用、SSR 安全） */
export function publishGlobalFirstPersonTourState(state: EeveeFirstPersonTourGlobalState): void {
  if (typeof window === 'undefined') return;
  (window as Window & { __EEVEE_FP_TOUR_STATE__?: EeveeFirstPersonTourGlobalState }).__EEVEE_FP_TOUR_STATE__ =
    Object.freeze({ ...state });
}

interface SmartCueScheduleItem {
  triggerSec: number;
  cueKey: FirstPersonTourSmartCueKey;
  actIndex: number;
}

function buildSmartCueSchedule(script: FirstPersonTourScript): SmartCueScheduleItem[] {
  const list: SmartCueScheduleItem[] = [];
  for (const act of script.acts) {
    if (act.key === 'enter_home') {
      // 第 2 幕「归家欢迎」逐屋渐亮：玄关(4.95s) → 餐厅(6.15s) → 客厅(7.35s)
      list.push({ triggerSec: 4.95, cueKey: 'enter_home_entry', actIndex: act.index });
      list.push({ triggerSec: 6.15, cueKey: 'enter_home_dining', actIndex: act.index });
      list.push({ triggerSec: act.smartTriggerSec, cueKey: 'enter_home', actIndex: act.index });
    } else {
      list.push({ triggerSec: act.smartTriggerSec, cueKey: act.key, actIndex: act.index });
    }
  }
  return list.sort((a, b) => a.triggerSec - b.triggerSec);
}

/**
 * 第一人称漫游独立 rAF 状态机控制器（Issue #667 + #671）：
 * - 统一调度「自动 6 幕剧情」与「自由漫游（WASD + 拖拽 360° + 房间快跳）」两种模式；
 * - 支持第 2 幕玄关→餐厅→客厅错峰逐屋渐亮与睡眠幕动态暗境检测；
 * - 相机无损快照与恢复，避免向 FloorPlanViewport 主文件堆砌业务逻辑。
 */
export class FirstPersonTourRuntime {
  private script: FirstPersonTourScript;
  private cueSchedule: SmartCueScheduleItem[];
  private freeWalk: FirstPersonFreeWalkController;
  private status: FirstPersonTourStatus = 'idle';
  private mode: FirstPersonTourMode = 'story';
  private activeRoomId: FirstPersonRoomJumpId | null = null;
  private elapsedSec = 0;
  private lastTriggeredCueIdx = -1;
  private lastHudBroadcastMs = -Infinity;
  private lastHudActIndex = -1;
  private lastHudStatus: FirstPersonTourStatus = 'idle';
  private lastHudMode: FirstPersonTourMode = 'story';
  private lastHudRoomId: FirstPersonRoomJumpId | null = null;
  private savedCamera: SavedCameraSnapshot | null = null;
  private latestPose: FirstPersonTourPose;

  constructor(compiled: CompiledFloorPlan) {
    this.script = resolveFirstPersonTourScript(compiled);
    this.cueSchedule = buildSmartCueSchedule(this.script);
    this.freeWalk = new FirstPersonFreeWalkController(compiled);
    this.latestPose = evaluateFirstPersonTour(this.script, 0);
  }

  setCompiled(compiled: CompiledFloorPlan): void {
    this.script = resolveFirstPersonTourScript(compiled);
    this.cueSchedule = buildSmartCueSchedule(this.script);
    this.freeWalk = new FirstPersonFreeWalkController(compiled);
    this.status = 'idle';
    this.mode = 'story';
    this.activeRoomId = null;
    this.elapsedSec = 0;
    this.lastTriggeredCueIdx = -1;
    this.lastHudActIndex = -1;
    this.lastHudStatus = 'idle';
    this.lastHudMode = 'story';
    this.lastHudRoomId = null;
    this.savedCamera = null;
    this.latestPose = evaluateFirstPersonTour(this.script, 0);
  }

  isActive(): boolean {
    return this.status !== 'idle';
  }

  getStatus(): FirstPersonTourStatus {
    return this.status;
  }

  getMode(): FirstPersonTourMode {
    return this.mode;
  }

  isSleepMoodActive(): boolean {
    return this.status !== 'idle' && this.mode === 'story' && this.latestPose.act.key === 'bed_sleep';
  }

  getScript(): FirstPersonTourScript {
    return this.script;
  }

  getLatestPose(): FirstPersonTourPose {
    return this.latestPose;
  }

  /** 返回供 window.__EEVEE_FP_TOUR_STATE__ 暴露的实时只读遥测快照 */
  getTelemetryState(fpClean = false): EeveeFirstPersonTourGlobalState {
    const durationSec = Math.max(0.001, this.script.durationSec);
    const progress =
      this.status === 'completed'
        ? 1
        : Math.max(0, Math.min(1, Number((this.elapsedSec / durationSec).toFixed(4))));
    return {
      active: this.status !== 'idle',
      actIndex: this.latestPose.actIndex,
      progress,
      done: this.status === 'completed',
      elapsedSec: Number(this.elapsedSec.toFixed(3)),
      durationSec: this.script.durationSec,
      status: this.status,
      mode: this.mode,
      fpClean,
    };
  }

  getSavedCamera(): SavedCameraSnapshot | null {
    return this.savedCamera;
  }

  getRoomJumps() {
    return this.freeWalk.getRoomJumps();
  }

  getHudSnapshot(): FirstPersonTourHudSnapshot {
    const pose = this.latestPose;
    return {
      active: this.status !== 'idle',
      status: this.status,
      mode: this.mode,
      activeRoomId: this.activeRoomId,
      roomJumps: this.freeWalk.getRoomJumps().map((r) => ({ id: r.id, label: r.label })),
      actIndex: pose.actIndex,
      actBadge: pose.act.badge,
      actTitle: pose.act.title,
      actSubtitle: pose.act.subtitle,
      elapsedSec: Number(this.elapsedSec.toFixed(2)),
      durationSec: this.script.durationSec,
      acts: this.script.acts.map((a) => ({
        index: a.index,
        badge: a.badge,
        title: a.title,
        subtitle: a.subtitle,
        startSec: a.startSec,
      })),
    };
  }

  private emitHud(callbacks: FirstPersonTourRuntimeCallbacks, force = false): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const actChanged = this.latestPose.actIndex !== this.lastHudActIndex;
    const statusChanged = this.status !== this.lastHudStatus;
    const modeChanged = this.mode !== this.lastHudMode;
    const roomChanged = this.activeRoomId !== this.lastHudRoomId;
    if (!force && !actChanged && !statusChanged && !modeChanged && !roomChanged && now - this.lastHudBroadcastMs < 140) {
      return;
    }
    this.lastHudBroadcastMs = now;
    this.lastHudActIndex = this.latestPose.actIndex;
    this.lastHudStatus = this.status;
    this.lastHudMode = this.mode;
    this.lastHudRoomId = this.activeRoomId;
    callbacks.onHudChange(this.getHudSnapshot());
  }

  private triggerCueForTime(
    timeSec: number,
    callbacks: FirstPersonTourRuntimeCallbacks,
    forceCurrent = false,
  ): void {
    let targetCueIdx = 0;
    if (forceCurrent) {
      // 跳幕/定位时：若命中第 2 幕起点则先触发玄关初亮，否则取 <= timeSec 的最新节拍
      for (let i = 0; i < this.cueSchedule.length; i++) {
        if (timeSec >= this.cueSchedule[i].triggerSec - 1e-4) targetCueIdx = i;
      }
      // 显式跳到某一幕开头（act.startSec）时保证至少切到本幕首拍
      let actIdx = 0;
      for (let i = 0; i < this.script.acts.length; i++) {
        if (timeSec >= this.script.acts[i].startSec - 1e-4) actIdx = i;
      }
      if (this.cueSchedule[targetCueIdx].actIndex < actIdx) {
        const firstCueOfAct = this.cueSchedule.findIndex((c) => c.actIndex === actIdx);
        if (firstCueOfAct >= 0) targetCueIdx = firstCueOfAct;
      }
    } else {
      for (let i = 0; i < this.cueSchedule.length; i++) {
        if (timeSec >= this.cueSchedule[i].triggerSec - 1e-4) targetCueIdx = i;
      }
    }

    if (forceCurrent || targetCueIdx !== this.lastTriggeredCueIdx) {
      this.lastTriggeredCueIdx = targetCueIdx;
      const cue = this.cueSchedule[targetCueIdx];
      if (cue) callbacks.onTriggerActSmartState(cue.cueKey, cue.actIndex);
    }
  }

  start(
    camera: THREE.PerspectiveCamera,
    target: THREE.Vector3,
    callbacks: FirstPersonTourRuntimeCallbacks,
  ): void {
    const wasIdle = this.status === 'idle';
    if (wasIdle) {
      this.savedCamera = {
        pos: camera.position.clone(),
        target: target.clone(),
        fov: camera.fov,
        near: camera.near,
      };
      callbacks.onEnterTour();
    }
    this.mode = 'story';
    this.activeRoomId = null;
    this.status = 'playing';
    this.elapsedSec = 0;
    this.lastTriggeredCueIdx = -1;
    this.latestPose = evaluateFirstPersonTour(this.script, 0);
    this.triggerCueForTime(0, callbacks, true);
    this.emitHud(callbacks, true);
  }

  stop(callbacks: FirstPersonTourRuntimeCallbacks): SavedCameraSnapshot | null {
    if (this.status === 'idle') return null;
    const restore = this.savedCamera;
    this.savedCamera = null;
    this.status = 'idle';
    this.mode = 'story';
    this.activeRoomId = null;
    this.elapsedSec = 0;
    this.lastTriggeredCueIdx = -1;
    this.freeWalk.clearKeys();
    this.freeWalk.clearManualDoors();
    this.latestPose = evaluateFirstPersonTour(this.script, 0);
    callbacks.onExitTour();
    this.emitHud(callbacks, true);
    return restore;
  }

  setMode(nextMode: FirstPersonTourMode, callbacks: FirstPersonTourRuntimeCallbacks): void {
    if (this.status === 'idle' || this.mode === nextMode) return;
    this.mode = nextMode;
    if (nextMode === 'freewalk') {
      // 从当前漫游位置无缝切入自由步行（若尚在室外高空俯冲段，则优雅落至室内玄关）
      const p = this.latestPose.position;
      if (p[1] > 2.2) {
        const entry = this.freeWalk.getRoomJumps()[0];
        if (entry) {
          this.freeWalk.enterFromPose(entry.pos, entry.target);
          this.activeRoomId = entry.id;
        }
      } else {
        this.freeWalk.enterFromPose(p, this.latestPose.target);
      }
      // 切入自由漫游时确保全屋归家暖光明亮宜人
      callbacks.onTriggerActSmartState('enter_home', 1);
      this.status = 'playing';
    } else {
      this.freeWalk.clearKeys();
      this.activeRoomId = null;
      this.status = this.elapsedSec >= this.script.durationSec - 1e-3 ? 'completed' : 'playing';
      this.latestPose = evaluateFirstPersonTour(this.script, this.elapsedSec);
      this.triggerCueForTime(this.elapsedSec, callbacks, true);
    }
    this.emitHud(callbacks, true);
  }

  jumpToRoom(roomId: FirstPersonRoomJumpId, callbacks: FirstPersonTourRuntimeCallbacks): void {
    if (this.status === 'idle') return;
    if (this.mode !== 'freewalk') {
      this.setMode('freewalk', callbacks);
    }
    const target = this.freeWalk.jumpToRoom(roomId);
    if (!target) return;
    this.activeRoomId = roomId;
    if (roomId === 'master') {
      callbacks.onTriggerActSmartState('master_welcome', 4);
    } else {
      callbacks.onTriggerActSmartState('enter_home', 1);
    }
    this.emitHud(callbacks, true);
  }

  setWalkKey(code: string, pressed: boolean): void {
    if (this.status === 'idle' || this.mode !== 'freewalk') return;
    this.freeWalk.setKey(code, pressed);
  }

  applyFreeLookDelta(dxPx: number, dyPx: number): void {
    if (this.status === 'idle' || this.mode !== 'freewalk') return;
    this.freeWalk.applyLookDelta(dxPx, dyPx);
  }

  setFreeWalkDoorOpen(openingId: string, open: boolean): void {
    if (this.status === 'idle' || this.mode !== 'freewalk') return;
    this.freeWalk.setManualDoorOpen(openingId, open);
  }

  getFreeWalkDoorOpen(openingId: string): boolean {
    return this.freeWalk.getDoorOpenState(openingId);
  }

  pause(callbacks: FirstPersonTourRuntimeCallbacks): void {
    if (this.mode !== 'story' || this.status !== 'playing') return;
    this.status = 'paused';
    this.emitHud(callbacks, true);
  }

  resume(callbacks: FirstPersonTourRuntimeCallbacks): void {
    if (this.mode !== 'story') return;
    if (this.status === 'paused') {
      this.status = 'playing';
      this.emitHud(callbacks, true);
    } else if (this.status === 'completed') {
      this.restart(callbacks);
    }
  }

  restart(callbacks: FirstPersonTourRuntimeCallbacks): void {
    if (this.status === 'idle') return;
    this.mode = 'story';
    this.activeRoomId = null;
    this.freeWalk.clearKeys();
    this.status = 'playing';
    this.elapsedSec = 0;
    this.lastTriggeredCueIdx = -1;
    this.latestPose = evaluateFirstPersonTour(this.script, 0);
    this.triggerCueForTime(0, callbacks, true);
    this.emitHud(callbacks, true);
  }

  jumpToAct(actIndex: number, callbacks: FirstPersonTourRuntimeCallbacks): void {
    if (this.status === 'idle') return;
    this.mode = 'story';
    this.activeRoomId = null;
    this.freeWalk.clearKeys();
    const clampedIdx = Math.max(0, Math.min(this.script.acts.length - 1, Math.floor(actIndex)));
    const act = this.script.acts[clampedIdx];
    this.elapsedSec = act.startSec;
    this.status = 'playing';
    this.lastTriggeredCueIdx = -1;
    this.latestPose = evaluateFirstPersonTour(this.script, this.elapsedSec);
    this.triggerCueForTime(this.elapsedSec, callbacks, true);
    this.emitHud(callbacks, true);
  }

  seekTo(timeSec: number, callbacks: FirstPersonTourRuntimeCallbacks, pauseAfterSeek = true): void {
    if (this.status === 'idle') return;
    this.mode = 'story';
    this.activeRoomId = null;
    this.freeWalk.clearKeys();
    this.elapsedSec = Math.max(0, Math.min(this.script.durationSec, timeSec));
    if (pauseAfterSeek) {
      this.status = this.elapsedSec >= this.script.durationSec - 1e-3 ? 'completed' : 'paused';
    }
    this.lastTriggeredCueIdx = -1;
    this.latestPose = evaluateFirstPersonTour(this.script, this.elapsedSec);
    this.triggerCueForTime(this.elapsedSec, callbacks, true);
    this.emitHud(callbacks, true);
  }

  /** 在 rAF 循环中推进一帧并返回当前相机位姿与门扇实时开度 */
  step(dtSec: number, callbacks: FirstPersonTourRuntimeCallbacks): FirstPersonTourPose {
    if (this.mode === 'freewalk' && this.status !== 'idle') {
      const fw = this.freeWalk.step(dtSec);
      this.activeRoomId = fw.activeRoomId;
      this.latestPose = {
        ...this.latestPose,
        position: fw.position,
        target: fw.target,
        fov: fw.fov,
        doorOverrides: fw.doorOverrides,
      };
      this.emitHud(callbacks, false);
      return this.latestPose;
    }

    if (this.status === 'playing') {
      this.elapsedSec = Math.min(this.script.durationSec, this.elapsedSec + Math.max(0, dtSec));
      this.latestPose = evaluateFirstPersonTour(this.script, this.elapsedSec);
      this.triggerCueForTime(this.elapsedSec, callbacks, false);
      if (this.elapsedSec >= this.script.durationSec - 1e-4) {
        this.status = 'completed';
        this.emitHud(callbacks, true);
      } else {
        this.emitHud(callbacks, false);
      }
    }
    return this.latestPose;
  }
}

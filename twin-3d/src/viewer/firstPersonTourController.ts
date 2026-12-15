import * as THREE from 'three';
import type { CompiledFloorPlan } from '../core/types';
import {
  evaluateFirstPersonTour,
  resolveFirstPersonTourScript,
  type FirstPersonTourActKey,
  type FirstPersonTourHudSnapshot,
  type FirstPersonTourPose,
  type FirstPersonTourScript,
  type FirstPersonTourStatus,
} from '../smart/firstPersonTour';

export interface SavedCameraSnapshot {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
  near: number;
}

export type FirstPersonTourAction = 'start' | 'pause' | 'resume' | 'stop' | 'restart' | 'jump' | 'seek';

export interface FirstPersonTourControlPayload {
  action: FirstPersonTourAction;
  actIndex?: number;
  timeSec?: number;
}

export interface FirstPersonTourRuntimeCallbacks {
  onHudChange: (hud: FirstPersonTourHudSnapshot) => void;
  onTriggerActSmartState: (actKey: FirstPersonTourActKey, actIndex: number) => void;
  onEnterTour: () => void;
  onExitTour: () => void;
}

/**
 * 第一人称漫游独立 rAF 状态机控制器（Issue #667）：
 * 从 FloorPlanViewport 抽离全部播放时钟、跳幕、暂停/继续、相机恢复快照与幕次触发防抖，
 * 避免向已超 1,000 行的视口主文件堆砌业务逻辑。
 */
export class FirstPersonTourRuntime {
  private script: FirstPersonTourScript;
  private status: FirstPersonTourStatus = 'idle';
  private elapsedSec = 0;
  private lastTriggeredActIndex = -1;
  private lastHudBroadcastMs = -Infinity;
  private lastHudActIndex = -1;
  private lastHudStatus: FirstPersonTourStatus = 'idle';
  private savedCamera: SavedCameraSnapshot | null = null;
  private latestPose: FirstPersonTourPose;

  constructor(compiled: CompiledFloorPlan) {
    this.script = resolveFirstPersonTourScript(compiled);
    this.latestPose = evaluateFirstPersonTour(this.script, 0);
  }

  setCompiled(compiled: CompiledFloorPlan): void {
    this.script = resolveFirstPersonTourScript(compiled);
    this.status = 'idle';
    this.elapsedSec = 0;
    this.lastTriggeredActIndex = -1;
    this.lastHudActIndex = -1;
    this.lastHudStatus = 'idle';
    this.savedCamera = null;
    this.latestPose = evaluateFirstPersonTour(this.script, 0);
  }

  isActive(): boolean {
    return this.status !== 'idle';
  }

  getStatus(): FirstPersonTourStatus {
    return this.status;
  }

  getScript(): FirstPersonTourScript {
    return this.script;
  }

  getLatestPose(): FirstPersonTourPose {
    return this.latestPose;
  }

  getSavedCamera(): SavedCameraSnapshot | null {
    return this.savedCamera;
  }

  getHudSnapshot(): FirstPersonTourHudSnapshot {
    const pose = this.latestPose;
    return {
      active: this.status !== 'idle',
      status: this.status,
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
    if (!force && !actChanged && !statusChanged && now - this.lastHudBroadcastMs < 140) return;
    this.lastHudBroadcastMs = now;
    this.lastHudActIndex = this.latestPose.actIndex;
    this.lastHudStatus = this.status;
    callbacks.onHudChange(this.getHudSnapshot());
  }

  private triggerActForTime(
    timeSec: number,
    callbacks: FirstPersonTourRuntimeCallbacks,
    forceCurrentAct = false,
  ): void {
    let targetActIdx = 0;
    for (let i = 0; i < this.script.acts.length; i++) {
      const act = this.script.acts[i];
      if (forceCurrentAct) {
        if (timeSec >= act.startSec - 1e-4) targetActIdx = i;
      } else if (timeSec >= act.smartTriggerSec - 1e-4) {
        targetActIdx = i;
      }
    }
    if (forceCurrentAct || targetActIdx !== this.lastTriggeredActIndex) {
      this.lastTriggeredActIndex = targetActIdx;
      const act = this.script.acts[targetActIdx];
      if (act) callbacks.onTriggerActSmartState(act.key, act.index);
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
    this.status = 'playing';
    this.elapsedSec = 0;
    this.lastTriggeredActIndex = -1;
    this.latestPose = evaluateFirstPersonTour(this.script, 0);
    this.triggerActForTime(0, callbacks, true);
    this.emitHud(callbacks, true);
  }

  stop(callbacks: FirstPersonTourRuntimeCallbacks): SavedCameraSnapshot | null {
    if (this.status === 'idle') return null;
    const restore = this.savedCamera;
    this.savedCamera = null;
    this.status = 'idle';
    this.elapsedSec = 0;
    this.lastTriggeredActIndex = -1;
    this.latestPose = evaluateFirstPersonTour(this.script, 0);
    callbacks.onExitTour();
    this.emitHud(callbacks, true);
    return restore;
  }

  pause(callbacks: FirstPersonTourRuntimeCallbacks): void {
    if (this.status !== 'playing') return;
    this.status = 'paused';
    this.emitHud(callbacks, true);
  }

  resume(callbacks: FirstPersonTourRuntimeCallbacks): void {
    if (this.status === 'paused') {
      this.status = 'playing';
      this.emitHud(callbacks, true);
    } else if (this.status === 'completed') {
      this.restart(callbacks);
    }
  }

  restart(callbacks: FirstPersonTourRuntimeCallbacks): void {
    if (this.status === 'idle') return;
    this.status = 'playing';
    this.elapsedSec = 0;
    this.lastTriggeredActIndex = -1;
    this.latestPose = evaluateFirstPersonTour(this.script, 0);
    this.triggerActForTime(0, callbacks, true);
    this.emitHud(callbacks, true);
  }

  jumpToAct(actIndex: number, callbacks: FirstPersonTourRuntimeCallbacks): void {
    if (this.status === 'idle') return;
    const clampedIdx = Math.max(0, Math.min(this.script.acts.length - 1, Math.floor(actIndex)));
    const act = this.script.acts[clampedIdx];
    this.elapsedSec = act.startSec;
    this.status = 'playing';
    this.lastTriggeredActIndex = -1;
    this.latestPose = evaluateFirstPersonTour(this.script, this.elapsedSec);
    this.triggerActForTime(this.elapsedSec, callbacks, true);
    this.emitHud(callbacks, true);
  }

  seekTo(timeSec: number, callbacks: FirstPersonTourRuntimeCallbacks, pauseAfterSeek = true): void {
    if (this.status === 'idle') return;
    this.elapsedSec = Math.max(0, Math.min(this.script.durationSec, timeSec));
    if (pauseAfterSeek) {
      this.status = this.elapsedSec >= this.script.durationSec - 1e-3 ? 'completed' : 'paused';
    }
    this.lastTriggeredActIndex = -1;
    this.latestPose = evaluateFirstPersonTour(this.script, this.elapsedSec);
    this.triggerActForTime(this.elapsedSec, callbacks, true);
    this.emitHud(callbacks, true);
  }

  /** 在 rAF 循环中推进一帧并返回当前相机位姿与门扇实时开度 */
  step(dtSec: number, callbacks: FirstPersonTourRuntimeCallbacks): FirstPersonTourPose {
    if (this.status === 'playing') {
      this.elapsedSec = Math.min(this.script.durationSec, this.elapsedSec + Math.max(0, dtSec));
      this.latestPose = evaluateFirstPersonTour(this.script, this.elapsedSec);
      this.triggerActForTime(this.elapsedSec, callbacks, false);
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

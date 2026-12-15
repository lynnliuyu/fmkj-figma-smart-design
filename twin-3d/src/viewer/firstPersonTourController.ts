import * as THREE from 'three';
import type { CompiledFloorPlan } from '../core/types';
import {
  evaluateFirstPersonTour, resolveFirstPersonTourScript,
  type FirstPersonTourHudSnapshot, type FirstPersonTourPose, type FirstPersonTourScript,
  type FirstPersonTourSmartCueKey, type FirstPersonTourStatus,
} from '../smart/firstPersonTour';
import { FirstPersonFreeWalkController, type FirstPersonRoomJumpId } from './firstPersonFreeWalk';

export interface SavedCameraSnapshot { pos: THREE.Vector3; target: THREE.Vector3; fov: number; near: number; }
export type FirstPersonTourMode = 'story' | 'freewalk';
export type FirstPersonTourAction = 'start' | 'pause' | 'resume' | 'stop' | 'restart' | 'jump' | 'seek' | 'set_mode' | 'jump_room';

export interface FirstPersonTourControlPayload {
  action: FirstPersonTourAction; actIndex?: number; timeSec?: number; mode?: FirstPersonTourMode; roomId?: FirstPersonRoomJumpId;
}
export interface FirstPersonTourRuntimeCallbacks {
  onHudChange: (hud: FirstPersonTourHudSnapshot) => void;
  onTriggerActSmartState: (cueKey: FirstPersonTourSmartCueKey, actIndex: number) => void;
  onEnterTour: () => void;
  onExitTour: () => void;
}
export interface EeveeFirstPersonTourGlobalState {
  active: boolean; actIndex: number; progress: number; done: boolean;
  elapsedSec: number; durationSec: number; status: FirstPersonTourStatus; mode: FirstPersonTourMode; fpClean: boolean;
}

export function computeAdaptiveFirstPersonFov(baseFovDeg: number, viewportAspect: number): number {
  if (!Number.isFinite(viewportAspect) || viewportAspect <= 0 || viewportAspect >= 1.1) return baseFovDeg;
  const targetHalfHorizTan = Math.tan(((baseFovDeg * Math.PI) / 180) * 0.5) * 1.15;
  const adaptedDeg = (2 * Math.atan(targetHalfHorizTan / Math.max(0.45, viewportAspect)) * 180) / Math.PI;
  return Math.max(baseFovDeg, Math.min(78, Number(adaptedDeg.toFixed(2))));
}

export function publishGlobalFirstPersonTourState(state: EeveeFirstPersonTourGlobalState): void {
  if (typeof window === 'undefined') return;
  (window as Window & { __EEVEE_FP_TOUR_STATE__?: EeveeFirstPersonTourGlobalState }).__EEVEE_FP_TOUR_STATE__ = Object.freeze({ ...state });
}

interface SmartCueScheduleItem { triggerSec: number; cueKey: FirstPersonTourSmartCueKey; actIndex: number; }

function buildSmartCueSchedule(script: FirstPersonTourScript): SmartCueScheduleItem[] {
  const list: SmartCueScheduleItem[] = [];
  for (const act of script.acts) {
    if (act.key === 'enter_home') {
      list.push({ triggerSec: 4.95, cueKey: 'enter_home_entry', actIndex: act.index }, { triggerSec: 6.15, cueKey: 'enter_home_dining', actIndex: act.index });
    }
    list.push({ triggerSec: act.smartTriggerSec, cueKey: act.key, actIndex: act.index });
  }
  return list.sort((a, b) => a.triggerSec - b.triggerSec);
}

export class FirstPersonTourRuntime {
  private script!: FirstPersonTourScript;
  private cueSchedule!: SmartCueScheduleItem[];
  private freeWalk!: FirstPersonFreeWalkController;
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
  private latestPose!: FirstPersonTourPose;

  constructor(compiled: CompiledFloorPlan) { this.setCompiled(compiled); }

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

  isActive(): boolean { return this.status !== 'idle'; }
  getStatus(): FirstPersonTourStatus { return this.status; }
  getMode(): FirstPersonTourMode { return this.mode; }
  isSleepMoodActive(): boolean { return this.status !== 'idle' && this.mode === 'story' && this.latestPose.act.key === 'bed_sleep'; }
  getScript(): FirstPersonTourScript { return this.script; }
  getLatestPose(): FirstPersonTourPose { return this.latestPose; }
  getSavedCamera(): SavedCameraSnapshot | null { return this.savedCamera; }
  getRoomJumps() { return this.freeWalk.getRoomJumps(); }

  getTelemetryState(fpClean = false): EeveeFirstPersonTourGlobalState {
    const dur = Math.max(0.001, this.script.durationSec);
    return {
      active: this.status !== 'idle', actIndex: this.latestPose.actIndex,
      progress: this.status === 'completed' ? 1 : Math.max(0, Math.min(1, Number((this.elapsedSec / dur).toFixed(4)))),
      done: this.status === 'completed', elapsedSec: Number(this.elapsedSec.toFixed(3)),
      durationSec: this.script.durationSec, status: this.status, mode: this.mode, fpClean,
    };
  }

  getHudSnapshot(): FirstPersonTourHudSnapshot {
    const pose = this.latestPose;
    return {
      active: this.status !== 'idle', status: this.status, mode: this.mode, activeRoomId: this.activeRoomId,
      roomJumps: this.freeWalk.getRoomJumps().map((r) => ({ id: r.id, label: r.label })),
      actIndex: pose.actIndex, actBadge: pose.act.badge, actTitle: pose.act.title, actSubtitle: pose.act.subtitle,
      elapsedSec: Number(this.elapsedSec.toFixed(2)), durationSec: this.script.durationSec,
      acts: this.script.acts.map(({ index, badge, title, subtitle, startSec }) => ({ index, badge, title, subtitle, startSec })),
    };
  }

  private emitHud(cbs: FirstPersonTourRuntimeCallbacks, force = false): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const changed = this.latestPose.actIndex !== this.lastHudActIndex || this.status !== this.lastHudStatus || this.mode !== this.lastHudMode || this.activeRoomId !== this.lastHudRoomId;
    if (!force && !changed && now - this.lastHudBroadcastMs < 140) return;
    this.lastHudBroadcastMs = now;
    this.lastHudActIndex = this.latestPose.actIndex;
    this.lastHudStatus = this.status;
    this.lastHudMode = this.mode;
    this.lastHudRoomId = this.activeRoomId;
    cbs.onHudChange(this.getHudSnapshot());
  }

  private triggerCueForTime(timeSec: number, cbs: FirstPersonTourRuntimeCallbacks, forceCurrent = false): void {
    let idx = 0;
    for (let i = 0; i < this.cueSchedule.length; i++) if (timeSec >= this.cueSchedule[i].triggerSec - 1e-4) idx = i;
    if (forceCurrent) {
      let actIdx = 0;
      for (let i = 0; i < this.script.acts.length; i++) if (timeSec >= this.script.acts[i].startSec - 1e-4) actIdx = i;
      if (this.cueSchedule[idx].actIndex < actIdx) {
        const first = this.cueSchedule.findIndex((c) => c.actIndex === actIdx);
        if (first >= 0) idx = first;
      }
    }
    if (forceCurrent || idx !== this.lastTriggeredCueIdx) {
      this.lastTriggeredCueIdx = idx;
      const cue = this.cueSchedule[idx];
      if (cue) cbs.onTriggerActSmartState(cue.cueKey, cue.actIndex);
    }
  }

  private resetStoryAt(timeSec: number, status: FirstPersonTourStatus, cbs: FirstPersonTourRuntimeCallbacks): void {
    this.mode = 'story';
    this.activeRoomId = null;
    this.freeWalk.clearKeys();
    this.elapsedSec = timeSec;
    this.status = status;
    this.lastTriggeredCueIdx = -1;
    this.latestPose = evaluateFirstPersonTour(this.script, timeSec);
    this.triggerCueForTime(timeSec, cbs, true);
    this.emitHud(cbs, true);
  }

  start(camera: THREE.PerspectiveCamera, target: THREE.Vector3, cbs: FirstPersonTourRuntimeCallbacks): void {
    if (this.status === 'idle') {
      this.savedCamera = { pos: camera.position.clone(), target: target.clone(), fov: camera.fov, near: camera.near };
      cbs.onEnterTour();
    }
    this.resetStoryAt(0, 'playing', cbs);
  }

  stop(cbs: FirstPersonTourRuntimeCallbacks): SavedCameraSnapshot | null {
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
    cbs.onExitTour();
    this.emitHud(cbs, true);
    return restore;
  }

  setMode(nextMode: FirstPersonTourMode, cbs: FirstPersonTourRuntimeCallbacks): void {
    if (this.status === 'idle' || this.mode === nextMode) return;
    this.mode = nextMode;
    if (nextMode === 'freewalk') {
      const p = this.latestPose.position;
      if (p[1] > 2.2) {
        const entry = this.freeWalk.getRoomJumps()[0];
        if (entry) { this.freeWalk.enterFromPose(entry.pos, entry.target); this.activeRoomId = entry.id; }
      } else {
        this.freeWalk.enterFromPose(p, this.latestPose.target);
      }
      cbs.onTriggerActSmartState('enter_home', 1);
      this.status = 'playing';
      this.emitHud(cbs, true);
    } else {
      this.resetStoryAt(this.elapsedSec, this.elapsedSec >= this.script.durationSec - 1e-3 ? 'completed' : 'playing', cbs);
    }
  }

  jumpToRoom(roomId: FirstPersonRoomJumpId, cbs: FirstPersonTourRuntimeCallbacks): void {
    if (this.status === 'idle') return;
    if (this.mode !== 'freewalk') this.setMode('freewalk', cbs);
    if (!this.freeWalk.jumpToRoom(roomId)) return;
    this.activeRoomId = roomId;
    cbs.onTriggerActSmartState(roomId === 'master' ? 'master_welcome' : 'enter_home', roomId === 'master' ? 4 : 1);
    this.emitHud(cbs, true);
  }

  setWalkKey(code: string, pressed: boolean): void { if (this.status !== 'idle' && this.mode === 'freewalk') this.freeWalk.setKey(code, pressed); }
  applyFreeLookDelta(dxPx: number, dyPx: number): void { if (this.status !== 'idle' && this.mode === 'freewalk') this.freeWalk.applyLookDelta(dxPx, dyPx); }
  setFreeWalkDoorOpen(openingId: string, open: boolean): void { if (this.status !== 'idle' && this.mode === 'freewalk') this.freeWalk.setManualDoorOpen(openingId, open); }
  getFreeWalkDoorOpen(openingId: string): boolean { return this.freeWalk.getDoorOpenState(openingId); }

  pause(cbs: FirstPersonTourRuntimeCallbacks): void {
    if (this.mode !== 'story' || this.status !== 'playing') return;
    this.status = 'paused';
    this.emitHud(cbs, true);
  }
  resume(cbs: FirstPersonTourRuntimeCallbacks): void {
    if (this.mode !== 'story') return;
    if (this.status === 'paused') { this.status = 'playing'; this.emitHud(cbs, true); }
    else if (this.status === 'completed') this.restart(cbs);
  }
  restart(cbs: FirstPersonTourRuntimeCallbacks): void { if (this.status !== 'idle') this.resetStoryAt(0, 'playing', cbs); }
  jumpToAct(actIndex: number, cbs: FirstPersonTourRuntimeCallbacks): void {
    if (this.status === 'idle') return;
    const act = this.script.acts[Math.max(0, Math.min(this.script.acts.length - 1, Math.floor(actIndex)))];
    this.resetStoryAt(act.startSec, 'playing', cbs);
  }
  seekTo(timeSec: number, cbs: FirstPersonTourRuntimeCallbacks, pauseAfterSeek = true): void {
    if (this.status === 'idle') return;
    const clamped = Math.max(0, Math.min(this.script.durationSec, timeSec));
    const nextStatus = pauseAfterSeek ? (clamped >= this.script.durationSec - 1e-3 ? 'completed' : 'paused') : this.status;
    this.resetStoryAt(clamped, nextStatus, cbs);
  }

  step(dtSec: number, cbs: FirstPersonTourRuntimeCallbacks): FirstPersonTourPose {
    if (this.mode === 'freewalk' && this.status !== 'idle') {
      const fw = this.freeWalk.step(dtSec);
      this.activeRoomId = fw.activeRoomId;
      this.latestPose = { ...this.latestPose, position: fw.position, target: fw.target, fov: fw.fov, doorOverrides: fw.doorOverrides };
      this.emitHud(cbs, false);
      return this.latestPose;
    }
    if (this.status === 'playing') {
      this.elapsedSec = Math.min(this.script.durationSec, this.elapsedSec + Math.max(0, dtSec));
      this.latestPose = evaluateFirstPersonTour(this.script, this.elapsedSec);
      this.triggerCueForTime(this.elapsedSec, cbs, false);
      if (this.elapsedSec >= this.script.durationSec - 1e-4) { this.status = 'completed'; this.emitHud(cbs, true); }
      else this.emitHud(cbs, false);
    }
    return this.latestPose;
  }
}

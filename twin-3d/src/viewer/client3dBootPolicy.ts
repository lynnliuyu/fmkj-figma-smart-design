import type { FloorPlanSpec } from '../core/types';
import type { EeveeEmbedMode } from '../eevee/protocol';

export type ShareModePolicy = 'none' | 'sandbox' | 'control' | 'view';
export type SyncModePolicy = 'optimistic' | 'optimistic_confirmed' | 'authoritative';
export type HudChromeMode = 'default' | 'frameless';
export type TailGlbSwapAction = 'immediate_silent' | 'queue_throttled' | 'immediate_fade';

export interface MorphFrameDeltaSummary {
  count: number; p50Ms: number; p95Ms: number; maxMs: number; longFrameCount50Ms: number;
}

export const MOBILE_PANEL_COLLAPSE_BREAKPOINT_PX = 768;
export const HERO_PANEL_EXPAND_BREAKPOINT_PX = 1024;
export const CLIENT_STANDBY_PLAN_ID = '__eevee_client_standby__';
export const CLIENT_MORPH_WARMUP_MAX_MS = 900;
export const MAX_TAIL_GLB_REVEALS_PER_FRAME_DURING_MORPH = 1;
export const MAX_TAIL_GLB_REVEALS_PER_FRAME_AFTER_MORPH = 2;
export const MORPH_SHADOW_THROTTLE_MS = 140;

export const CLIENT_STANDBY_PLACEHOLDER_PLAN: FloorPlanSpec = {
  meta: {
    id: CLIENT_STANDBY_PLAN_ID, name: '等待项目数据',
    description: '客户端嵌入式 3D 视口轻量化待命占位，收到宿主项目载荷后立即单次编译真实项目。',
    unit: 'mm', lightingDesignMode: 'no_main_light', acDesignMode: 'central',
  },
  walls: [], openings: [], rooms: [], items: [],
};

export const isClientStandbyPlanId = (planId: string | null | undefined): boolean => planId === CLIENT_STANDBY_PLAN_ID;

export const shouldAwaitHostProjectPlan = (opts: { embedMode: EeveeEmbedMode; hasExplicitPlanParam: boolean; initialAssetLab: boolean }): boolean =>
  !opts.initialAssetLab && !opts.hasExplicitPlanParam && (opts.embedMode === 'design' || opts.embedMode === 'share');

export function resolveInitialBootPlan(params: URLSearchParams, embedMode: EeveeEmbedMode, demos: readonly FloorPlanSpec[], initialAssetLab: boolean): { initialPlan: FloorPlanSpec; awaitHostProject: boolean; hasExplicitPlanParam: boolean } {
  const trimmedPlan = (params.get('plan') ?? params.get('demo') ?? '').trim();
  const hasExplicitPlanParam = trimmedPlan.length > 0;
  if (shouldAwaitHostProjectPlan({ embedMode, hasExplicitPlanParam, initialAssetLab })) {
    return { initialPlan: CLIENT_STANDBY_PLACEHOLDER_PLAN, awaitHostProject: true, hasExplicitPlanParam: false };
  }
  const matched = hasExplicitPlanParam ? demos.find((p) => p.meta.id === trimmedPlan) : undefined;
  return { initialPlan: matched ?? demos[0], awaitHostProject: false, hasExplicitPlanParam };
}

export const shouldWarmupBeforeClientMorph = (opts: { warmupBeforeMorph: boolean; standby: boolean; isHeroScrub: boolean; viewDimension: '2d' | '3d' }): boolean =>
  opts.warmupBeforeMorph && !opts.standby && !opts.isHeroScrub && opts.viewDimension === '3d';

export function shouldAllowScenePrecompile(opts: { morphActive: boolean; warmingUp: boolean; force?: boolean }): { allowNow: boolean; deferUntilAfterMorph: boolean } {
  if (opts.morphActive) return { allowNow: false, deferUntilAfterMorph: true };
  if (opts.warmingUp && !opts.force) return { allowNow: false, deferUntilAfterMorph: false };
  return { allowNow: true, deferUntilAfterMorph: false };
}

export const resolveTailGlbSwapAction = (opts: { warmingUp: boolean; morphActive: boolean }): TailGlbSwapAction =>
  opts.warmingUp ? 'immediate_silent' : opts.morphActive ? 'queue_throttled' : 'immediate_fade';

export const computeTailGlbRevealBudget = (morphActive: boolean): number =>
  morphActive ? MAX_TAIL_GLB_REVEALS_PER_FRAME_DURING_MORPH : MAX_TAIL_GLB_REVEALS_PER_FRAME_AFTER_MORPH;

export function summarizeMorphFrameDeltas(deltasMs: readonly number[]): MorphFrameDeltaSummary {
  const valid = deltasMs.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  if (valid.length === 0) return { count: 0, p50Ms: 0, p95Ms: 0, maxMs: 0, longFrameCount50Ms: 0 };
  const pick = (q: number) => Number(valid[Math.min(valid.length - 1, Math.max(0, Math.floor((valid.length - 1) * q)))].toFixed(2));
  let longCount = 0;
  for (const v of valid) if (v > 50) longCount += 1;
  return { count: valid.length, p50Ms: pick(0.5), p95Ms: pick(0.95), maxMs: Number(valid[valid.length - 1].toFixed(2)), longFrameCount50Ms: longCount };
}

export function resolveShareViewMode(params: URLSearchParams, embedMode: EeveeEmbedMode): ShareModePolicy {
  const perm = (params.get('perm') ?? '').trim().toLowerCase();
  const readonlyRaw = (params.get('readonly') ?? '').trim().toLowerCase();
  if (perm === 'view' || readonlyRaw === '1' || readonlyRaw === 'true') return 'view';
  if (perm === 'sandbox') return 'sandbox';
  if (Boolean(params.get('share')) || embedMode === 'share') {
    return perm === 'control' && (Boolean(params.get('ws')?.trim()) || embedMode === 'live') ? 'control' : 'sandbox';
  }
  return 'none';
}

export function resolveEngineSyncMode(opts: { syncParam: string | null; embedMode: EeveeEmbedMode; wsUrl: string | null; shareMode: ShareModePolicy }): SyncModePolicy {
  if (opts.syncParam === 'authoritative' || opts.syncParam === 'optimistic' || opts.syncParam === 'optimistic_confirmed') return opts.syncParam;
  if (Boolean(opts.wsUrl?.trim()) || opts.embedMode === 'live') return 'optimistic_confirmed';
  if (opts.embedMode === 'hero' || opts.embedMode === 'design' || opts.embedMode === 'share' || opts.shareMode !== 'none') return 'optimistic';
  return 'optimistic_confirmed';
}

export function isSandboxZeroWritebackMode(opts: { embedMode: EeveeEmbedMode; shareMode: ShareModePolicy; wsUrl: string | null }): boolean {
  if (opts.shareMode === 'sandbox' || opts.shareMode === 'view') return true;
  return opts.embedMode === 'share' && opts.shareMode !== 'control' && !opts.wsUrl?.trim();
}

export const resolveHudChromeMode = (params: URLSearchParams): HudChromeMode =>
  (params.get('hud') ?? '').trim().toLowerCase() === 'frameless' ? 'frameless' : 'default';

export function shouldHideAllUiControls(params: URLSearchParams): boolean {
  const isDisabled = (raw: string | null) => { const n = raw?.trim().toLowerCase(); return n === '0' || n === 'false'; };
  return isDisabled(params.get('ui')) || isDisabled(params.get('controls'));
}

export const shouldRenderSmartControlPanel = (opts: { embedMode: EeveeEmbedMode; awaitHostProject: boolean; hideAllUi: boolean }): boolean =>
  !opts.awaitHostProject && !opts.hideAllUi;

export const shouldRenderLegacyHudOverlay = (opts: { embedMode: EeveeEmbedMode; hudMode: HudChromeMode; awaitHostProject: boolean; hideAllUi: boolean }): boolean =>
  !opts.awaitHostProject && !opts.hideAllUi && opts.embedMode !== 'hero' && opts.hudMode !== 'frameless';

export const shouldFadeHideSmartControlPanel = (opts: { embedMode: EeveeEmbedMode; hudMode: HudChromeMode; viewDimension: '2d' | '3d'; isMorphing: boolean; heroInBlueprintOrMorph: boolean }): boolean =>
  opts.isMorphing || opts.heroInBlueprintOrMorph || ((opts.embedMode === 'hero' || opts.hudMode === 'frameless') && opts.viewDimension === '2d');

export const shouldHideOwnSmartPanelTrigger = (opts: { embedMode: EeveeEmbedMode; hudMode?: HudChromeMode }): boolean =>
  opts.embedMode === 'hero' || opts.hudMode === 'frameless';

export function shouldCollapseSmartPanelByDefault(opts: { embedMode: EeveeEmbedMode; shareMode: ShareModePolicy; viewportWidth?: number; hudMode?: HudChromeMode }): boolean {
  const w = opts.viewportWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 1440);
  if (opts.embedMode === 'hero' || opts.hudMode === 'frameless' || opts.embedMode === 'design' || opts.embedMode === 'share' || opts.shareMode !== 'none') return true;
  return w <= MOBILE_PANEL_COLLAPSE_BREAKPOINT_PX;
}

/** Issue #778 方案 A：默认首屏隐藏半空白色 Wi-Fi 波纹环，仅在用户主动点击「Wi-Fi 覆盖」/进入网络演示幕或显式 ?wifi=1 时展开 */
export const shouldHideWifiCoverageByDefault = (_opts: { embedMode: EeveeEmbedMode; shareMode: ShareModePolicy }): boolean => true;

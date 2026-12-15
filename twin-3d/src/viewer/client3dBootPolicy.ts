import type { FloorPlanSpec } from '../core/types';
import type { EeveeEmbedMode } from '../eevee/protocol';

export type ShareModePolicy = 'none' | 'sandbox' | 'control' | 'view';
export type SyncModePolicy = 'optimistic' | 'optimistic_confirmed' | 'authoritative';
export type HudChromeMode = 'default' | 'frameless';

/** 移动端默认收起全屋智控面板的视口宽度阈值（px） */
export const MOBILE_PANEL_COLLAPSE_BREAKPOINT_PX = 768;

/** 官网首页（embed=hero）与无框模式（hud=frameless）默认展开面板的桌面宽度阈值（px） */
export const HERO_PANEL_EXPAND_BREAKPOINT_PX = 1024;

/** 客户端嵌入式视口（embed=design / embed=share 未显式带 ?plan=）的轻量待命占位 ID */
export const CLIENT_STANDBY_PLAN_ID = '__eevee_client_standby__';

/** 收到真实项目载荷后的最大首屏 GLB 预热等待时长（ms），超时自动兜底放行 2D→3D 入场动画 */
export const CLIENT_MORPH_WARMUP_MAX_MS = 900;

/** 2D→3D 入场动画期间每帧允许显影的尾包 GLB 上限，避免多模型同帧上传抖动 */
export const MAX_TAIL_GLB_REVEALS_PER_FRAME_DURING_MORPH = 1;

/** 动画结束后每帧允许排空的尾包 GLB 上限 */
export const MAX_TAIL_GLB_REVEALS_PER_FRAME_AFTER_MORPH = 2;

/** 2D→3D 入场动画期间阴影烘焙最小时间间隔（ms），避免每帧全屋重烘阴影 */
export const MORPH_SHADOW_THROTTLE_MS = 140;

/**
 * 极轻量空白占位户型：零墙体、零房间、零家居物品、零底图（绝不触发 reference-floorplan-2d.jpg 或示范屋 GLB 请求）。
 * 仅供 embed=design / embed=share 未显式传 ?plan= 时在收到 eevee:init_from_project 前迅速发出 twin:ready。
 */
export const CLIENT_STANDBY_PLACEHOLDER_PLAN: FloorPlanSpec = {
  meta: {
    id: CLIENT_STANDBY_PLAN_ID,
    name: '等待项目数据',
    description: '客户端嵌入式 3D 视口轻量化待命占位，收到宿主项目载荷后立即单次编译真实项目。',
    unit: 'mm',
    lightingDesignMode: 'no_main_light',
    acDesignMode: 'central',
  },
  walls: [],
  openings: [],
  rooms: [],
  items: [],
};

export function isClientStandbyPlanId(planId: string | null | undefined): boolean {
  return planId === CLIENT_STANDBY_PLAN_ID;
}

/**
 * 判定启动时是否应进入轻量黑曜石待命态（绝不编译示范屋 DEMO_FLOOR_PLANS[0]）：
 * - 仅在 embed=design 或 embed=share 且未显式指定 ?plan= 且未打开 ?mode=asset-lab 时生效；
 * - embed=hero、standalone、显式 ?plan=、?mode=asset-lab 100% 保持原行为零回归。
 */
export function shouldAwaitHostProjectPlan(opts: {
  embedMode: EeveeEmbedMode;
  hasExplicitPlanParam: boolean;
  initialAssetLab: boolean;
}): boolean {
  if (opts.initialAssetLab) return false;
  if (opts.hasExplicitPlanParam) return false;
  return opts.embedMode === 'design' || opts.embedMode === 'share';
}

/** 解析初始启动户型：嵌入式客户端未指定 ?plan= 时直接返回空白待命占位，严禁挂载示范屋 */
export function resolveInitialBootPlan(
  params: URLSearchParams,
  embedMode: EeveeEmbedMode,
  demos: readonly FloorPlanSpec[],
  initialAssetLab: boolean
): {
  initialPlan: FloorPlanSpec;
  awaitHostProject: boolean;
  hasExplicitPlanParam: boolean;
} {
  const planParam = params.get('plan') ?? params.get('demo');
  const trimmedPlan = planParam ? planParam.trim() : '';
  const hasExplicitPlanParam = trimmedPlan.length > 0;
  const awaitHostProject = shouldAwaitHostProjectPlan({
    embedMode,
    hasExplicitPlanParam,
    initialAssetLab,
  });
  if (awaitHostProject) {
    return {
      initialPlan: CLIENT_STANDBY_PLACEHOLDER_PLAN,
      awaitHostProject: true,
      hasExplicitPlanParam: false,
    };
  }
  const matched = hasExplicitPlanParam
    ? demos.find((p) => p.meta.id === trimmedPlan)
    : undefined;
  return {
    initialPlan: matched ?? demos[0],
    awaitHostProject: false,
    hasExplicitPlanParam,
  };
}

/** 判定客户端收到真实项目后是否启用短暂预热窗口（等 GLB 就绪或 <=900ms 超时 + 单次 precompile 再播动画） */
export function shouldWarmupBeforeClientMorph(opts: {
  warmupBeforeMorph: boolean;
  standby: boolean;
  isHeroScrub: boolean;
  viewDimension: '2d' | '3d';
}): boolean {
  if (!opts.warmupBeforeMorph) return false;
  if (opts.standby || opts.isHeroScrub) return false;
  return opts.viewDimension === '3d';
}

/**
 * 同步 Shader 预编译门禁：
 * - blueprintMorph 播放期间严禁触发同步 renderer.compile（避免数百毫秒冻帧），改为延后到动画结束后执行；
 * - 预热窗口进行中跳过零散编译，留待预热收口时统一执行单次编译。
 */
export function shouldAllowScenePrecompile(opts: {
  morphActive: boolean;
  warmingUp: boolean;
  force?: boolean;
}): { allowNow: boolean; deferUntilAfterMorph: boolean } {
  if (opts.morphActive) {
    return { allowNow: false, deferUntilAfterMorph: true };
  }
  if (opts.warmingUp && !opts.force) {
    return { allowNow: false, deferUntilAfterMorph: false };
  }
  return { allowNow: true, deferUntilAfterMorph: false };
}

export type TailGlbSwapAction = 'immediate_silent' | 'queue_throttled' | 'immediate_fade';

/**
 * 异步 GLB 热替换分流策略：
 * - 预热幕布遮挡期间：直接静默就位（scale=1、不推入 fadeIn、不刷阴影标脏）；
 * - 2D→3D 入场动画播放期间：先隐藏入队，按帧限流每帧最多 1 个平滑显影，杜绝多模型同帧上传抢帧；
 * - 常规稳态：保持既有 260ms 平滑淡入与阴影刷新。
 */
export function resolveTailGlbSwapAction(opts: {
  warmingUp: boolean;
  morphActive: boolean;
}): TailGlbSwapAction {
  if (opts.warmingUp) return 'immediate_silent';
  if (opts.morphActive) return 'queue_throttled';
  return 'immediate_fade';
}

export function computeTailGlbRevealBudget(morphActive: boolean): number {
  return morphActive
    ? MAX_TAIL_GLB_REVEALS_PER_FRAME_DURING_MORPH
    : MAX_TAIL_GLB_REVEALS_PER_FRAME_AFTER_MORPH;
}

export interface MorphFrameDeltaSummary {
  count: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  longFrameCount50Ms: number;
}

/** 汇总 2D→3D 动画帧间隔分布（p50 / p95 / max / >50ms 长帧数） */
export function summarizeMorphFrameDeltas(deltasMs: readonly number[]): MorphFrameDeltaSummary {
  const valid = deltasMs.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  if (valid.length === 0) {
    return { count: 0, p50Ms: 0, p95Ms: 0, maxMs: 0, longFrameCount50Ms: 0 };
  }
  const pick = (q: number) => {
    const idx = Math.min(valid.length - 1, Math.max(0, Math.floor((valid.length - 1) * q)));
    return Number(valid[idx].toFixed(2));
  };
  let longCount = 0;
  for (const v of valid) {
    if (v > 50) longCount += 1;
  }
  return {
    count: valid.length,
    p50Ms: pick(0.5),
    p95Ms: pick(0.95),
    maxMs: Number(valid[valid.length - 1].toFixed(2)),
    longFrameCount50Ms: longCount,
  };
}

/**
 * 解析分享页权限模式（Issue #527 · D3）：
 * - 显式 `perm=view` 或 `readonly=1/true` 严格保留只读查看兼容；
 * - 显式 `perm=sandbox` 进入纯前端 WebGL 沙盒体验（可自由开关设备与场景，严格零回写）；
 * - `?share=1` / `?embed=share` 未显式传 `readonly=1` / `perm=view` 时：仅当同时显式 `perm=control` 且连有实机 (`ws=` / `embed=live`) 走 `control`，否则默认走 `sandbox`。
 */
export function resolveShareViewMode(
  params: URLSearchParams,
  embedMode: EeveeEmbedMode
): ShareModePolicy {
  const perm = (params.get('perm') ?? '').trim().toLowerCase();
  const readonlyRaw = (params.get('readonly') ?? '').trim().toLowerCase();
  const isExplicitReadOnly = perm === 'view' || readonlyRaw === '1' || readonlyRaw === 'true';
  const hasShareFlag = Boolean(params.get('share')) || embedMode === 'share';
  const hasWs = Boolean(params.get('ws')?.trim());

  if (isExplicitReadOnly && (hasShareFlag || perm === 'view' || readonlyRaw === '1' || readonlyRaw === 'true')) {
    return 'view';
  }
  if (perm === 'sandbox') {
    return 'sandbox';
  }
  if (hasShareFlag) {
    if (perm === 'control' && (hasWs || embedMode === 'live')) {
      return 'control';
    }
    return 'sandbox';
  }
  return 'none';
}

/**
 * 判定引擎默认同步模式（Issue #527 · 根治真实项目 5s 回滚）：
 * - 显式 `?sync=` 参数优先；
 * - 仅实机直连（`embed=live` 或显式 `ws=`）保留 `optimistic_confirmed` 回执确认/超时回滚；
 * - 虚拟设计工作台（`design`）、业主分享沙盒（`share` / `sandbox`）与官网展厅（`hero`）默认走 `optimistic`，点击秒响应且永不 5 秒超时回滚。
 */
export function resolveEngineSyncMode(opts: {
  syncParam: string | null;
  embedMode: EeveeEmbedMode;
  wsUrl: string | null;
  shareMode: ShareModePolicy;
}): SyncModePolicy {
  if (opts.syncParam === 'authoritative') return 'authoritative';
  if (opts.syncParam === 'optimistic') return 'optimistic';
  if (opts.syncParam === 'optimistic_confirmed') return 'optimistic_confirmed';

  const hasWs = Boolean(opts.wsUrl && opts.wsUrl.trim().length > 0);
  if (hasWs || opts.embedMode === 'live') {
    return 'optimistic_confirmed';
  }
  if (
    opts.embedMode === 'hero' ||
    opts.embedMode === 'design' ||
    opts.embedMode === 'share' ||
    opts.shareMode !== 'none'
  ) {
    return 'optimistic';
  }
  return 'optimistic_confirmed';
}

/** 判定当前是否处于纯前端 3D 沙盒零回写模式（严禁向父窗口或网关发送 `twin:device_intent` 实机写指令） */
export function isSandboxZeroWritebackMode(opts: {
  embedMode: EeveeEmbedMode;
  shareMode: ShareModePolicy;
  wsUrl: string | null;
}): boolean {
  if (opts.shareMode === 'sandbox') return true;
  if (opts.shareMode === 'view') return true;
  const hasWs = Boolean(opts.wsUrl && opts.wsUrl.trim().length > 0);
  return opts.embedMode === 'share' && opts.shareMode !== 'control' && !hasWs;
}

/** 解析 HUD 外框模式：`?hud=frameless` 隐藏旧版带框顶栏与底栏，仅留无框全屋智控面板与全息特写 */
export function resolveHudChromeMode(params: URLSearchParams): HudChromeMode {
  return (params.get('hud') ?? '').trim().toLowerCase() === 'frameless' ? 'frameless' : 'default';
}

/** 判定 URL 是否显式要求零 UI 控件（`ui=0/false` 或 `controls=0/false`） */
export function shouldHideAllUiControls(params: URLSearchParams): boolean {
  const isDisabled = (raw: string | null) => {
    if (raw === null) return false;
    const n = raw.trim().toLowerCase();
    return n === '0' || n === 'false';
  };
  return isDisabled(params.get('ui')) || isDisabled(params.get('controls'));
}

/** 判定是否应渲染新版无框「全屋智控面板」（首页 embed=hero、分享页、工作台与独立页统一启用） */
export function shouldRenderSmartControlPanel(opts: {
  embedMode: EeveeEmbedMode;
  awaitHostProject: boolean;
  hideAllUi: boolean;
}): boolean {
  return !opts.awaitHostProject && !opts.hideAllUi;
}

/** 判定是否应渲染旧版带框 HudOverlay（embed=hero 或 hud=frameless 下完全不渲染，杜绝双顶栏与带框按钮） */
export function shouldRenderLegacyHudOverlay(opts: {
  embedMode: EeveeEmbedMode;
  hudMode: HudChromeMode;
  awaitHostProject: boolean;
  hideAllUi: boolean;
}): boolean {
  if (opts.awaitHostProject || opts.hideAllUi) return false;
  if (opts.embedMode === 'hero' || opts.hudMode === 'frameless') return false;
  return true;
}

/** 判定面板在 2D 蓝图态或 2D→3D 升维播片期是否应平滑淡出隐退（绝不遮挡 4K 蓝图与升维动画） */
export function shouldFadeHideSmartControlPanel(opts: {
  embedMode: EeveeEmbedMode;
  hudMode: HudChromeMode;
  viewDimension: '2d' | '3d';
  isMorphing: boolean;
  heroInBlueprintOrMorph: boolean;
}): boolean {
  if (opts.isMorphing || opts.heroInBlueprintOrMorph) return true;
  if ((opts.embedMode === 'hero' || opts.hudMode === 'frameless') && opts.viewDimension === '2d') {
    return true;
  }
  return false;
}

/** 判定是否隐藏 SmartControlPanel 自带开关按钮（embed=hero / hud=frameless 由宿主右侧纵列统一开关，绝不出现双入口） */
export function shouldHideOwnSmartPanelTrigger(opts: {
  embedMode: EeveeEmbedMode;
  hudMode?: HudChromeMode;
}): boolean {
  return opts.embedMode === 'hero' || opts.hudMode === 'frameless';
}

/**
 * 判定全屋智控面板是否应默认收起：
 * - `embed=hero` 或 `hud=frameless`：默认收起（由宿主右侧纵列「智控」统一开关，首屏左半屏与 3D 主体 100% 清净）；
 * - `design`/`share` 及 `<= 768px` 移动端默认收起；
 * - 独立访问 `/twin-3d/` 桌面端（> 768px）保持展开并贴靠右侧边缘。
 */
export function shouldCollapseSmartPanelByDefault(opts: {
  embedMode: EeveeEmbedMode;
  shareMode: ShareModePolicy;
  viewportWidth?: number;
  hudMode?: HudChromeMode;
}): boolean {
  const w = opts.viewportWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 1440);
  if (
    opts.embedMode === 'hero' ||
    opts.hudMode === 'frameless' ||
    opts.embedMode === 'design' ||
    opts.embedMode === 'share' ||
    opts.shareMode !== 'none'
  ) {
    return true;
  }
  return w <= MOBILE_PANEL_COLLAPSE_BREAKPOINT_PX;
}

export function shouldHideWifiCoverageByDefault(_opts: {
  embedMode: EeveeEmbedMode;
  shareMode: ShareModePolicy;
}): boolean {
  return false;
}

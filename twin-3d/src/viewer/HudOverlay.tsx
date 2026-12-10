import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Cloud,
  CloudRain,
  Code2,
  Compass,
  Copy,
  Eye,
  Gauge,
  Grid,
  Lock,
  MoreHorizontal,
  Ruler,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Sun,
  Thermometer,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import { ALL_ASSETS, CATEGORY_LABELS } from '../assets/registry';
import { CINEMA_CAMERA_PRESETS } from '../core/cinemaCameras';
import { buildCompactAiManifest, parseFloorPlanJson } from '../core/schema';
import { DEFAULT_RESIDENTIAL_STANDARDS, STANDARD_LABELS } from '../core/standards';
import type {
  AcDesignMode,
  CameraPreset,
  CinemaCameraPresetId,
  CompiledFloorPlan,
  FloorPlanSpec,
  LightingDesignMode,
  ResolvedItem,
  StudioTheme,
  WallDisplayMode,
  WeatherType,
} from '../core/types';
import type {
  EeveeCompiledPointMeta,
  EeveeEmbedMode,
  EeveeQuoteContext,
} from '../eevee';
import { ALL_ZONE_PRESETS } from '../presets';
import type { CommandNotice } from '../sdk/FloorPlanStudioEngine';
import type { ViewDimensionMode } from '../smart/blueprintMorph3D';
import { formatSolarHour } from '../smart/solarLighting';
import type { SelectedSmartDevice } from '../smart/smartEffects3D';
import type { AcMode, SmartHomeState } from '../smart/smartHomeTypes';
import type { RenderQualityProfile } from './FloorPlanViewport';
import { ShareLinkModal } from './ShareLinkModal';

export type ShareViewMode = 'none' | 'control' | 'view';

export interface DirectDeviceControls {
  onToggleLight: (lightId: string) => void;
  onChangeLight: (lightId: string, patch: { brightness?: number; kelvin?: number }) => void;
  onToggleLightStrip: (stripId: string) => void;
  onChangeLightStrip: (stripId: string, patch: { brightness?: number; kelvin?: number }) => void;
  onToggleBaseboard: () => void;
  onChangeBaseboardBrightness: (brightness: number) => void;
  onChangeLightingDesignMode: (mode: LightingDesignMode) => void;
  onChangeAcDesignMode: (mode: AcDesignMode) => void;
  onChangeCurtain: (curtainId: string, openPercent: number) => void;
  onToggleAc: (acId: string) => void;
  onChangeAc: (acId: string, patch: { targetTemp?: number; mode?: AcMode }) => void;
  onToggleFloorHeating: (zoneId: string) => void;
  onChangeFloorHeatingTemp: (zoneId: string, targetTemp: number) => void;
  onToggleFloorHeatingPipeVisible: (visible: boolean) => void;
  onToggleTv: (tvId: string) => void;
  onToggleLock: (lockId: string) => void;
  onToggleCamera: (cameraId: string) => void;
  onToggleContact: (contactId: string) => void;
  onToggleHazardAlert: (hazardId?: string) => void;
}

export interface HudOverlayProps {
  demos: FloorPlanSpec[];
  activeDemoId: string;
  onSelectDemo: (id: string) => void;
  compiled: CompiledFloorPlan;
  smartState: SmartHomeState;
  theme: StudioTheme;
  onThemeChange: (t: StudioTheme) => void;
  weather: WeatherType;
  onWeatherChange: (w: WeatherType) => void;
  solarHour: number;
  onSolarHourChange: (hour: number) => void;
  translucentMode: boolean;
  onToggleTranslucent: () => void;
  wallMode: WallDisplayMode;
  onWallModeChange: (m: WallDisplayMode) => void;
  cameraPreset: CameraPreset;
  onCameraPreset: (p: CameraPreset) => void;
  cinemaCameraPreset?: CinemaCameraPresetId;
  onCinemaCameraPreset?: (p: CinemaCameraPresetId) => void;
  showEdges: boolean;
  onToggleEdges: () => void;
  showAnnotations: boolean;
  onToggleAnnotations: () => void;
  mepHighlight: boolean;
  onToggleMepHighlight: () => void;
  selectedItem: ResolvedItem | null;
  selectedSmartDevice?: SelectedSmartDevice | null;
  selectedItemColor?: string | null;
  onChangeItemColor?: (itemId: string, hex: string | null) => void;
  onClearSelection: () => void;
  deviceControls?: DirectDeviceControls;
  onApplyCustomPlan: (spec: FloorPlanSpec) => void;
  shareMode?: ShareViewMode;
  shareTitle?: string;
  /** Eevee 嵌入模式：standalone(独立站) | design(项目工作台) | share(客户分享/展示) | live(桌面端真机控屏) */
  embedMode?: EeveeEmbedMode;
  /** 若当前选中的 3D 设备来自 Eevee 真实点位图，携带其点位编号与报价商品信息 */
  selectedEeveePoint?: EeveeCompiledPointMeta | null;
  /** Eevee 报价阶段上下文（控制有/无主灯及空调方案锁定状态） */
  quoteContext?: EeveeQuoteContext | null;
  /** 是否显示 Wi-Fi 信号覆盖波纹层 */
  showWifiCoverage?: boolean;
  onToggleWifiCoverage?: () => void;
  /** 点击「查看报价单对应项」回传宿主跳转 */
  onOpenQuoteItem?: (meta: EeveeCompiledPointMeta) => void;
  qualityProfile?: RenderQualityProfile;
  onQualityProfileChange?: (q: RenderQualityProfile) => void;
  pendingCount?: number;
  commandNotice?: CommandNotice | null;
  onDismissCommandNotice?: () => void;
  viewDimension?: ViewDimensionMode;
  onViewDimensionChange?: (mode: ViewDimensionMode) => void;
  onReplayMorph?: () => void;
  onExportRenderPng?: () => void;
  /** 进入资产库用电设备特效展台 (?mode=asset-lab)，仅非嵌入独立模式展示 */
  onOpenAssetLab?: () => void;
}

type ModalKind = null | 'json' | 'manifest' | 'standards' | 'share';

export const HudOverlay: React.FC<HudOverlayProps> = ({
  demos,
  activeDemoId,
  onSelectDemo,
  compiled,
  smartState,
  theme,
  onThemeChange,
  weather,
  onWeatherChange,
  solarHour,
  onSolarHourChange,
  translucentMode,
  onToggleTranslucent,
  wallMode,
  onWallModeChange,
  cameraPreset,
  onCameraPreset,
  cinemaCameraPreset = 'overview',
  onCinemaCameraPreset,
  showEdges,
  onToggleEdges,
  showAnnotations,
  onToggleAnnotations,
  mepHighlight,
  onToggleMepHighlight,
  selectedItem,
  selectedSmartDevice = null,
  selectedItemColor = null,
  onChangeItemColor,
  onClearSelection,
  deviceControls,
  onApplyCustomPlan,
  shareMode = 'none',
  shareTitle,
  embedMode = 'standalone',
  selectedEeveePoint = null,
  quoteContext = null,
  showWifiCoverage = true,
  onToggleWifiCoverage,
  onOpenQuoteItem,
  qualityProfile = 'auto',
  onQualityProfileChange,
  pendingCount = 0,
  commandNotice,
  onDismissCommandNotice,
  viewDimension = '3d',
  onViewDimensionChange,
  onReplayMorph,
  onExportRenderPng,
  onOpenAssetLab,
}) => {
  const isShareView = shareMode !== 'none' || embedMode === 'share';
  const isHostEmbedded = embedMode !== 'standalone';
  const isDesignEmbed = embedMode === 'design';
  const designModesLocked = Boolean(isShareView || quoteContext?.lockDesignModes);
  const designStageHint = quoteContext?.isFinalized
    ? quoteContext.lockReason || '已按定稿报价锁定，如需调整请先修改点位图与报价单'
    : quoteContext && !isShareView
      ? '方案对比预览，最终以点位图与定稿报价为准'
      : null;

  const renderEeveePointQuoteCard = (meta: EeveeCompiledPointMeta) => {
    const typeDisplay =
      meta.categoryName && meta.categoryName !== meta.deviceLabel
        ? `${meta.categoryName} · ${meta.deviceLabel}`
        : meta.deviceLabel;
    return (
      <div className="inspector-device-ctrl" data-slot="twin3d-eevee-quote-card">
        <div className="eevee-product-thumb-row">
          {meta.productImageUrl && (
            <img
              src={meta.productImageUrl}
              alt={meta.productName ?? meta.deviceLabel}
              className="eevee-product-thumb"
            />
          )}
          <div className="eevee-product-meta">
            <div className="eevee-product-brand">
              {[meta.brandName, typeDisplay].filter(Boolean).join(' · ')}
            </div>
            <strong>{meta.productName ?? '待在报价单选配'}</strong>
            {meta.productModel && (
              <div className="eevee-product-sku">型号：{meta.productModel}</div>
            )}
          </div>
        </div>
        {meta.roomName && (
          <div className="ctrl-status-row">
            <span>所属区域</span>
            <strong>{meta.roomName}</strong>
          </div>
        )}
        {typeof meta.unitPrice === 'number' && (
          <div className="ctrl-status-row">
            <span>报价单价</span>
            <strong className="accent-text">
              ¥{meta.unitPrice.toLocaleString('zh-CN')}
            </strong>
          </div>
        )}
        {typeof meta.quoteQty === 'number' && meta.quoteQty > 0 && (
          <div className="ctrl-status-row">
            <span>报价数量</span>
            <strong>共 {meta.quoteQty} 件</strong>
          </div>
        )}
        {!isShareView && embedMode === 'design' && meta.quoteId && onOpenQuoteItem && (
          <button
            type="button"
            className="ctrl-primary-btn"
            data-slot="twin3d-open-quote-item"
            onClick={() => onOpenQuoteItem(meta)}
          >
            定位报价单对应项
          </button>
        )}
      </div>
    );
  };
  const [modal, setModal] = useState<ModalKind>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [solarPopoverOpen, setSolarPopoverOpen] = useState(false);
  const [jsonDraft, setJsonDraft] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const aiManifestText = useMemo(
    () => (modal === 'manifest' ? JSON.stringify(buildCompactAiManifest(ALL_ASSETS, ALL_ZONE_PRESETS), null, 2) : ''),
    [modal]
  );

  const avgTemp = useMemo(() => {
    const list = Object.values(smartState.rooms);
    if (list.length === 0) return '24.0';
    return (list.reduce((sum, r) => sum + r.tempC, 0) / list.length).toFixed(1);
  }, [smartState.rooms]);

  const powerDisplay =
    smartState.totalPowerW >= 1000
      ? `${(smartState.totalPowerW / 1000).toFixed(2)} kW`
      : `${smartState.totalPowerW} W`;

  const securityBadge = useMemo(() => {
    if (smartState.security.activeAlert) {
      return { text: '安防告警', cls: 'pill-alert', alert: true };
    }
    if (smartState.security.armMode === 'away_armed') {
      return { text: '离家布防', cls: 'pill-amber', alert: false };
    }
    if (smartState.security.armMode === 'home_armed') {
      return { text: '居家布防', cls: 'pill-safe', alert: false };
    }
    return { text: '已撤防', cls: 'pill-muted', alert: false };
  }, [smartState.security]);

  const openJsonEditor = () => {
    setMenuOpen(false);
    setJsonDraft(JSON.stringify(compiled.spec, null, 2));
    setJsonError(null);
    setModal('json');
  };

  const handleApplyJson = () => {
    const res = parseFloorPlanJson(jsonDraft);
    if (!res.ok) {
      setJsonError(res.error);
      return;
    }
    setJsonError(null);
    onApplyCustomPlan(res.data);
    setModal(null);
  };

  const copyText = (text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <>
      {/* 极简单一顶部悬浮栏（design 嵌入模式改停靠底部中央，避让宿主左上返回与右上极简操作胶囊） */}
      <header className={`top-minimal-bar ${isDesignEmbed ? 'is-design-embed' : ''}`}>
        {!isDesignEmbed && (
          <div className="top-left-cluster">
            <div className="eevee-brand glass-pill">
              <span className={`eevee-dot ${pendingCount > 0 ? 'is-syncing' : ''}`} />
              <strong>EEVEE</strong>
              <span className="eevee-sub">
                {isShareView ? (shareTitle || compiled.spec.meta.name) : '3D 智控空间'}
              </span>
              {shareMode === 'view' && (
                <span className="share-readonly-badge" title="当前分享链接为只读查看权限">
                  <Lock size={11} /> 只读
                </span>
              )}
              {pendingCount > 0 && (
                <span className="sync-pending-badge" title="已触发动效，等待 Home Assistant 确认回执">
                  同步中…
                </span>
              )}
            </div>

            <div className="live-telemetry-strip glass-pill">
              <span className="tele-item" title="实时总功率">
                <Zap size={13} className="tele-amber" />
                <strong>{powerDisplay}</strong>
              </span>
              <span className="tele-sep" />
              <span className="tele-item" title="室内平均温度">
                <Thermometer size={13} className="tele-cyan" />
                <strong>{avgTemp}°C</strong>
              </span>
              <span className="tele-sep" />
              <span className={`tele-item ${securityBadge.cls}`} title="当前安防态势">
                {securityBadge.alert ? <ShieldAlert size={13} /> : <ShieldCheck size={13} />}
                <strong>{securityBadge.text}</strong>
              </span>
            </div>

            {!isShareView &&
              !isHostEmbedded &&
              demos.some((d) => d.meta.id === 'reference_residence_110') &&
              demos.some((d) => d.meta.id === 'villa_garage_180') && (
                <div
                  className="glass-pill mood-switcher"
                  data-slot="twin3d-plan-switcher"
                  role="group"
                  aria-label="切换样板户型"
                  title="一键切换 110㎡ 现代平层 ↔ 180㎡ 双车位人车家别墅"
                >
                  <button
                    type="button"
                    className={`mood-btn ${activeDemoId === 'reference_residence_110' ? 'active' : ''}`}
                    onClick={() => onSelectDemo('reference_residence_110')}
                  >
                    110㎡ 平层
                  </button>
                  <button
                    type="button"
                    className={`mood-btn ${activeDemoId === 'villa_garage_180' ? 'active' : ''}`}
                    onClick={() => onSelectDemo('villa_garage_180')}
                  >
                    180㎡ 别墅
                  </button>
                </div>
              )}
          </div>
        )}

        <div className="top-right-cluster">
          {/* 真实日照时段切换（日间 / 黄昏 / 夜晚 / 晨曦）+ 实时太阳时刻滑条 */}
          <div className="solar-menu-wrap">
            <div className="glass-pill mood-switcher" title="切换真实物理日照时段与太阳方位">
              {(
                [
                  { id: 'sunny', label: '日间', dot: '#facc15' },
                  { id: 'sunset', label: '黄昏', dot: '#f97316' },
                  { id: 'night', label: '夜晚', dot: '#38bdf8' },
                  { id: 'mist', label: '晨曦', dot: '#cbd5e1' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  className={`mood-btn ${theme === m.id ? 'active' : ''}`}
                  onClick={() => onThemeChange(m.id)}
                >
                  <span className="mood-dot" style={{ background: m.dot }} />
                  {m.label}
                </button>
              ))}
              <button
                type="button"
                className={`solar-time-btn ${solarPopoverOpen ? 'active' : ''}`}
                onClick={() => {
                  setMenuOpen(false);
                  setSolarPopoverOpen((v) => !v);
                }}
                title="拖拽实时太阳时刻，观察影子与室内光线动态推移"
              >
                <Clock size={12} />
                <span>{formatSolarHour(solarHour)}</span>
              </button>
            </div>

            {solarPopoverOpen && (
              <div className="solar-popover glass-card">
                <div className="solar-pop-head">
                  <span>实时日照轨迹</span>
                  <strong>{formatSolarHour(solarHour)}</strong>
                </div>
                <input
                  type="range"
                  className="solar-range"
                  min={6}
                  max={23}
                  step={0.15}
                  value={Math.max(6, Math.min(23, solarHour))}
                  onChange={(e) => onSolarHourChange(Number(e.target.value))}
                />
                <div className="solar-ticks">
                  <span>06:00 晨</span>
                  <span>12:30 午</span>
                  <span>17:45 昏</span>
                  <span>22:00 夜</span>
                </div>
              </div>
            )}
          </div>

          {/* 3D 天气系统切换（极简图标胶囊，单行不折行） */}
          <div className="glass-pill weather-switcher" title="切换 3D 实时天气系统">
            {(
              [
                { id: 'clear', label: '晴朗', icon: <Sun size={13} /> },
                { id: 'cloudy', label: '多云', icon: <Cloud size={13} /> },
                { id: 'rain', label: '细雨', icon: <CloudRain size={13} /> },
                { id: 'snow', label: '飘雪', icon: <Snowflake size={13} /> },
              ] as const
            ).map((w) => (
              <button
                key={w.id}
                type="button"
                className={`weather-btn ${weather === w.id ? 'active' : ''}`}
                onClick={() => onWeatherChange(w.id)}
                title={`天气：${w.label}`}
                aria-label={`天气：${w.label}`}
              >
                {w.icon}
              </button>
            ))}
          </div>

          {onViewDimensionChange && (
            <div
              className={`glass-pill dim-seg-switch ${viewDimension === '3d' ? 'is-3d' : 'is-2d'}`}
              role="group"
              aria-label="切换 2D 建筑平面图与 3D 空间"
              title="平滑切换 2D 建筑平面图与 3D 智控空间（快捷键 T）"
            >
              <span className="dim-seg-pill" aria-hidden="true" />
              <button
                type="button"
                className={`dim-seg-btn ${viewDimension === '2d' ? 'active' : ''}`}
                onClick={() => onViewDimensionChange('2d')}
              >
                <Grid size={12} /> 2D
              </button>
              <button
                type="button"
                className={`dim-seg-btn ${viewDimension === '3d' ? 'active' : ''}`}
                onClick={() => {
                  if (viewDimension === '3d') onReplayMorph?.();
                  else onViewDimensionChange('3d');
                }}
              >
                <Compass size={12} /> 3D
              </button>
            </div>
          )}

          <button
            className={`glass-pill action-pill ${translucentMode ? 'active-cyan' : ''}`}
            onClick={onToggleTranslucent}
            title="磨砂玻璃墙体 / 实体白模墙体"
          >
            <Eye size={13} /> {translucentMode ? '玻璃墙' : '实体墙'}
          </button>

          {onToggleWifiCoverage && (
            <button
              type="button"
              data-slot="twin3d-wifi-toggle"
              className={`glass-pill action-pill ${showWifiCoverage ? 'active-cyan' : ''}`}
              onClick={onToggleWifiCoverage}
              title="显示/隐藏全屋 Wi-Fi 信号覆盖范围与墙体衰减波纹"
            >
              <Wifi size={13} /> Wi-Fi 覆盖
            </button>
          )}

          {onExportRenderPng && !isDesignEmbed && (
            <button
              className="glass-pill action-pill"
              onClick={onExportRenderPng}
              title="一键导出 2K 无 UI 高清 3D 渲染效果图（PNG）"
            >
              <Camera size={13} /> 出图
            </button>
          )}

          {!isShareView && !isHostEmbedded && onOpenAssetLab && (
            <button
              type="button"
              data-slot="twin3d-open-asset-lab"
              className="glass-pill action-pill"
              onClick={onOpenAssetLab}
              title="打开资产库 12 大类用电设备特效展台（悬停/点击/运行三态点验）"
            >
              <Sparkles size={13} /> 特效展台
            </button>
          )}

          {!isShareView && !isHostEmbedded && (
            <button
              className="glass-pill action-pill"
              onClick={() => {
                setMenuOpen(false);
                setModal('share');
              }}
              title="生成独立客户分享网页链接"
            >
              <Share2 size={14} /> 分享
            </button>
          )}

          {!isShareView && (
          <div className="more-menu-wrap">
            <button
              className={`glass-pill action-pill ${menuOpen ? 'active' : ''}`}
              onClick={() => setMenuOpen((v) => !v)}
              title="切换户型、墙体剖切、性能与 JSON 工具"
            >
              <MoreHorizontal size={15} /> 更多
            </button>

            {menuOpen && (
              <div className="more-popover glass-card">
                {!isHostEmbedded && (
                  <div className="pop-section">
                    <div className="pop-label">示范户型</div>
                    <div className="pop-btn-col">
                      {demos.map((d) => (
                        <button
                          key={d.meta.id}
                          className={`pop-item ${d.meta.id === activeDemoId ? 'active' : ''}`}
                          onClick={() => {
                            onSelectDemo(d.meta.id);
                            setMenuOpen(false);
                          }}
                        >
                          {d.meta.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {onQualityProfileChange && (
                  <div className="pop-section">
                    <div className="pop-label">
                      <Gauge size={11} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                      渲染性能档位
                    </div>
                    <div className="pop-seg share-seg-4">
                      {(
                        [
                          { id: 'auto', label: '自动' },
                          { id: 'high', label: '高画质' },
                          { id: 'balanced', label: '均衡' },
                          { id: 'lite', label: '省电' },
                        ] as const
                      ).map((q) => (
                        <button
                          key={q.id}
                          className={qualityProfile === q.id ? 'active' : ''}
                          onClick={() => onQualityProfileChange(q.id)}
                        >
                          {q.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {deviceControls && (
                  <div className="pop-section">
                    <div className="pop-label">
                      照明方案参数{' '}
                      {quoteContext?.lockDesignModes && (
                        <span className="pop-lock-badge">
                          <Lock size={10} /> 已锁定
                        </span>
                      )}
                    </div>
                    <div className="pop-seg">
                      <button
                        type="button"
                        disabled={designModesLocked}
                        className={smartState.lightingDesignMode === 'main_light' ? 'active' : ''}
                        onClick={() => deviceControls.onChangeLightingDesignMode('main_light')}
                      >
                        有主灯
                      </button>
                      <button
                        type="button"
                        disabled={designModesLocked}
                        className={smartState.lightingDesignMode === 'no_main_light' ? 'active' : ''}
                        onClick={() => deviceControls.onChangeLightingDesignMode('no_main_light')}
                      >
                        无主灯
                      </button>
                    </div>
                    {designStageHint && <div className="pop-stage-hint">{designStageHint}</div>}
                  </div>
                )}

                {deviceControls && (
                  <div className="pop-section">
                    <div className="pop-label">
                      空调配置方案{' '}
                      {quoteContext?.lockDesignModes && (
                        <span className="pop-lock-badge">
                          <Lock size={10} /> 已锁定
                        </span>
                      )}
                    </div>
                    <div className="pop-seg">
                      <button
                        type="button"
                        disabled={designModesLocked}
                        className={smartState.acDesignMode === 'central' ? 'active' : ''}
                        onClick={() => deviceControls.onChangeAcDesignMode('central')}
                      >
                        中央空调
                      </button>
                      <button
                        type="button"
                        disabled={designModesLocked}
                        className={smartState.acDesignMode === 'wall_split' ? 'active' : ''}
                        onClick={() => deviceControls.onChangeAcDesignMode('wall_split')}
                      >
                        挂机空调
                      </button>
                    </div>
                    {designStageHint && <div className="pop-stage-hint">{designStageHint}</div>}
                  </div>
                )}

                {deviceControls && smartState.floorHeating.length > 0 && (
                  <div className="pop-section">
                    <div className="pop-label">水地暖盘管展示</div>
                    <div className="pop-seg">
                      <button
                        className={smartState.floorHeatingPipeVisible ? 'active' : ''}
                        onClick={() => deviceControls.onToggleFloorHeatingPipeVisible(true)}
                      >
                        透视盘管
                      </button>
                      <button
                        className={!smartState.floorHeatingPipeVisible ? 'active' : ''}
                        onClick={() => deviceControls.onToggleFloorHeatingPipeVisible(false)}
                      >
                        采暖显热
                      </button>
                    </div>
                  </div>
                )}

                <div className="pop-section">
                  <div className="pop-label">3D 相机视角</div>
                  <div className="pop-seg">
                    {(
                      [
                        { id: 'iso', label: '轴测' },
                        { id: 'perspective', label: '透视' },
                        { id: 'top', label: '顶视' },
                      ] as const
                    ).map((cp) => (
                      <button
                        key={cp.id}
                        className={cameraPreset === cp.id ? 'active' : ''}
                        onClick={() => onCameraPreset(cp.id)}
                      >
                        {cp.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pop-section">
                  <div className="pop-label">墙体剖切</div>
                  <div className="pop-seg">
                    {(['cutaway', 'full', 'low'] as const).map((wm) => (
                      <button
                        key={wm}
                        className={wallMode === wm ? 'active' : ''}
                        onClick={() => onWallModeChange(wm)}
                      >
                        {wm === 'cutaway' ? '智能' : wm === 'full' ? '全高' : '低矮'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pop-section">
                  <div className="pop-label">工程叠加层</div>
                  <div className="pop-toggle-grid">
                    <button className={showEdges ? 'active' : ''} onClick={onToggleEdges}>
                      建筑折边线
                    </button>
                    <button
                      className={showAnnotations ? 'active' : ''}
                      onClick={onToggleAnnotations}
                    >
                      房顶温度
                    </button>
                    <button
                      className={mepHighlight ? 'active' : ''}
                      onClick={onToggleMepHighlight}
                    >
                      强弱电标高
                    </button>
                  </div>
                </div>

                <div className="pop-section">
                  <div className="pop-label">协议与标准（Eevee / AI 接入）</div>
                  <div className="pop-btn-col">
                    <button
                      className="pop-item"
                      onClick={() => {
                        setMenuOpen(false);
                        setModal('standards');
                      }}
                    >
                      <Ruler size={13} /> 中国住宅建筑与机电国标库
                    </button>
                    <button className="pop-item" onClick={openJsonEditor}>
                      <Code2 size={13} /> 编辑户型声明式 JSON
                    </button>
                    <button
                      className="pop-item"
                      onClick={() => {
                        setMenuOpen(false);
                        setModal('manifest');
                      }}
                    >
                      <Sparkles size={13} /> 导出 AI 极简模型字典
                    </button>
                  </div>
                </div>

                <div className="pop-footer-status">
                  {compiled.issues.length === 0 ? (
                    <span className="ok-text">
                      <CheckCircle2 size={13} /> 规范与穿模校验：0 异常
                    </span>
                  ) : (
                    <span className="warn-text">
                      <AlertTriangle size={13} /> 空间提示：{compiled.issues.length} 项
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
          )}
        </div>
      </header>

      {/* 建筑样板间级一键电影机位胶囊（不遮挡 3D 主体与底部栏） */}
      {onCinemaCameraPreset && viewDimension === '3d' && (
        <div
          className={`cinema-camera-dock glass-pill ${isDesignEmbed ? 'is-design-embed' : ''}`}
          data-slot="twin3d-cinema-cameras"
          role="group"
          aria-label="电影级机位一键切换"
        >
          {CINEMA_CAMERA_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              data-cinema-preset={preset.id}
              aria-pressed={cinemaCameraPreset === preset.id}
              className={`cinema-cam-btn ${cinemaCameraPreset === preset.id ? 'active' : ''}`}
              onClick={() => onCinemaCameraPreset(preset.id)}
              title={preset.descriptionZh}
            >
              {preset.labelZh}
            </button>
          ))}
        </div>
      )}

      {/* 设备控制回执失败/超时回滚提示条 */}
      {commandNotice && (
        <div className="command-notice-toast glass-pill" role="status">
          <AlertTriangle size={14} className="notice-icon" />
          <span>{commandNotice.message}</span>
          {onDismissCommandNotice && (
            <button
              type="button"
              className="notice-close-btn"
              onClick={onDismissCommandNotice}
              aria-label="关闭提示"
            >
              <X size={13} />
            </button>
          )}
        </div>
      )}

      {/* 右下交互式智能设备直控卡（仅针对可控制/有状态的智能硬件、灯具、灯带、无主灯具、窗帘、暖通与安防设备） */}
      {selectedSmartDevice && (deviceControls || selectedEeveePoint) && (() => {
        const { kind, entityId } = selectedSmartDevice;
        const curtain =
          kind === 'curtain'
            ? smartState.curtains.find((c) => c.openingId === entityId || c.id === entityId)
            : undefined;
        const cam =
          kind === 'camera'
            ? smartState.security.cameras.find((c) => c.id === entityId)
            : undefined;
        const lock =
          kind === 'lock'
            ? smartState.security.locks.find((l) => l.id === entityId)
            : undefined;
        const contact =
          kind === 'contact'
            ? smartState.security.contacts.find((c) => c.id === entityId)
            : undefined;
        const hazard =
          kind === 'hazard'
            ? smartState.security.hazards.find((h) => h.id === entityId)
            : undefined;
        const isBaseboard = kind === 'light_strip' && entityId === 'baseboard_strip';
        const lightStrip =
          kind === 'light_strip' && !isBaseboard
            ? smartState.lightStrips.find((s) => s.id === entityId)
            : undefined;
        const noMainRoomLight =
          kind === 'no_main_light'
            ? smartState.lights.find((l) => l.roomId === entityId)
            : undefined;
        const noMainRoomName =
          kind === 'no_main_light'
            ? compiled.roomMetrics.find((r) => r.id === entityId)?.name ??
              noMainRoomLight?.name ??
              '房间'
            : undefined;
        const smartAcUnit =
          kind === 'ac_unit'
            ? smartState.acs.find((a) => a.roomId === entityId || a.id === entityId)
            : undefined;
        const floorHeatingZone =
          kind === 'floor_heating'
            ? smartState.floorHeating.find((f) => f.id === entityId || f.roomId === entityId)
            : undefined;

        const title =
          curtain?.name ??
          cam?.name ??
          lock?.name ??
          contact?.name ??
          hazard?.name ??
          (isBaseboard ? '全屋踢脚线感应灯带' : undefined) ??
          lightStrip?.name ??
          (noMainRoomName ? `${noMainRoomName}无主灯组` : undefined) ??
          smartAcUnit?.name ??
          floorHeatingZone?.name ??
          '智能设备';
        const subCat =
          kind === 'curtain'
            ? '电动窗帘 · 可直控'
            : kind === 'camera'
              ? '智能安防摄像头'
              : kind === 'lock'
                ? '智能门锁'
                : kind === 'contact'
                  ? '门窗磁传感器'
                  : kind === 'light_strip'
                    ? '建筑暗藏线性灯带 · 可直控'
                    : kind === 'no_main_light'
                      ? '无主灯 · 防眩筒射灯 / 磁吸轨道'
                      : kind === 'ac_unit'
                        ? smartState.acDesignMode === 'central'
                          ? '中央空调 · 嵌入式无边框线性风口'
                          : '壁挂式空调室内机'
                        : kind === 'floor_heating'
                          ? '全屋水地暖 · 智能温控面板'
                          : hazard?.kind === 'smoke'
                            ? '吸顶烟雾报警器'
                            : '贴地水浸传感器';

        return (
          <div className="hud-inspector-compact glass-card">
            <div className="inspector-head">
              <div>
                <div className="inspector-cat">
                  {selectedEeveePoint
                    ? `点位编号 · ${selectedEeveePoint.pointCode || selectedEeveePoint.pointId}`
                    : subCat}
                </div>
                <div className="inspector-title">
                  {selectedEeveePoint?.productName ?? title}
                </div>
              </div>
              <button className="close-mini" onClick={onClearSelection} aria-label="关闭">
                <X size={15} />
              </button>
            </div>

            {selectedEeveePoint && renderEeveePointQuoteCard(selectedEeveePoint)}

            {deviceControls && (
              <>
            {curtain && (
              <div className="inspector-device-ctrl">
                <div className="ctrl-status-row">
                  <span>当前开合度</span>
                  <strong className="accent-text">{Math.round(curtain.openPercent)}%</strong>
                </div>
                <input
                  type="range"
                  className="ctrl-range"
                  min={0}
                  max={100}
                  value={Math.round(curtain.openPercent)}
                  onChange={(e) => deviceControls.onChangeCurtain(curtain.id, Number(e.target.value))}
                />
                <div className="ctrl-btn-row">
                  <button
                    className={`ctrl-chip ${curtain.openPercent >= 95 ? 'active' : ''}`}
                    onClick={() => deviceControls.onChangeCurtain(curtain.id, 100)}
                  >
                    全开
                  </button>
                  <button
                    className={`ctrl-chip ${curtain.openPercent > 20 && curtain.openPercent < 80 ? 'active' : ''}`}
                    onClick={() => deviceControls.onChangeCurtain(curtain.id, 50)}
                  >
                    半开
                  </button>
                  <button
                    className={`ctrl-chip ${curtain.openPercent <= 5 ? 'active' : ''}`}
                    onClick={() => deviceControls.onChangeCurtain(curtain.id, 0)}
                  >
                    闭合
                  </button>
                </div>
              </div>
            )}

            {cam && (
              <div className="inspector-device-ctrl">
                <div className="ctrl-status-row">
                  <span>巡航监测状态</span>
                  <strong className={cam.on ? 'accent-text' : ''}>
                    {cam.motionDetected ? '侦测移动告警' : cam.on ? '布防巡航中' : '已休眠'}
                  </strong>
                </div>
                <button
                  className={`ctrl-primary-btn ${cam.on ? 'active' : ''}`}
                  onClick={() => deviceControls.onToggleCamera(cam.id)}
                >
                  {cam.on ? '关闭摄像头巡航' : '开启摄像头巡航'}
                </button>
              </div>
            )}

            {lock && (
              <div className="inspector-device-ctrl">
                <div className="ctrl-status-row">
                  <span>门锁安全态</span>
                  <strong className={lock.locked ? 'accent-text' : ''}>
                    {lock.locked ? '已反锁' : '已解锁'}
                  </strong>
                </div>
                <button
                  className={`ctrl-primary-btn ${lock.locked ? 'active' : ''}`}
                  onClick={() => deviceControls.onToggleLock(lock.id)}
                >
                  {lock.locked ? '远程解锁' : '立即上锁'}
                </button>
              </div>
            )}

            {contact && (
              <div className="inspector-device-ctrl">
                <div className="ctrl-status-row">
                  <span>门窗磁状态</span>
                  <strong className={contact.open ? 'danger-text' : 'accent-text'}>
                    {contact.open ? '已打开' : '已闭合'}
                  </strong>
                </div>
                <button
                  className={`ctrl-primary-btn ${contact.open ? 'danger' : ''}`}
                  onClick={() => deviceControls.onToggleContact(contact.id)}
                >
                  {contact.open ? '恢复闭合' : '模拟打开门窗'}
                </button>
              </div>
            )}

            {hazard && (
              <div className="inspector-device-ctrl">
                <div className="ctrl-status-row">
                  <span>传感状态</span>
                  <strong className={hazard.triggered ? 'danger-text' : 'accent-text'}>
                    {hazard.triggered ? '告警触发中！' : '正常监测中'}
                  </strong>
                </div>
                <button
                  className={`ctrl-primary-btn ${hazard.triggered ? 'danger' : ''}`}
                  onClick={() => deviceControls.onToggleHazardAlert(hazard.id)}
                >
                  {hazard.triggered ? '解除告警' : '模拟触发告警'}
                </button>
              </div>
            )}

            {isBaseboard && (
              <div className="inspector-device-ctrl">
                <div className="ctrl-status-row">
                  <span>全屋踢脚线微光</span>
                  <button
                    className={`ctrl-pill-toggle ${smartState.baseboardStrip.on ? 'active' : ''}`}
                    onClick={deviceControls.onToggleBaseboard}
                  >
                    {smartState.baseboardStrip.on ? '已开启' : '已关闭'}
                  </button>
                </div>
                <input
                  type="range"
                  className="ctrl-range"
                  min={0}
                  max={100}
                  value={smartState.baseboardStrip.on ? Math.round(smartState.baseboardStrip.brightness) : 0}
                  onChange={(e) => deviceControls.onChangeBaseboardBrightness(Number(e.target.value))}
                />
              </div>
            )}

            {lightStrip && (
              <div className="inspector-device-ctrl">
                <div className="ctrl-status-row">
                  <span>亮度 · {lightStrip.on ? `${Math.round(lightStrip.brightness)}%` : '已关'}</span>
                  <button
                    className={`ctrl-pill-toggle ${lightStrip.on ? 'active' : ''}`}
                    onClick={() => deviceControls.onToggleLightStrip(lightStrip.id)}
                  >
                    {lightStrip.on ? '已开启' : '已关闭'}
                  </button>
                </div>
                <input
                  type="range"
                  className="ctrl-range"
                  min={0}
                  max={100}
                  value={lightStrip.on ? Math.round(lightStrip.brightness) : 0}
                  onChange={(e) =>
                    deviceControls.onChangeLightStrip(lightStrip.id, {
                      brightness: Number(e.target.value),
                    })
                  }
                />
                <div className="ctrl-btn-row">
                  {[
                    { label: '暖光', k: 2700 },
                    { label: '柔光', k: 3500 },
                    { label: '日光', k: 5000 },
                  ].map((opt) => (
                    <button
                      key={opt.k}
                      className={`ctrl-chip ${Math.abs(lightStrip.kelvin - opt.k) < 450 ? 'active' : ''}`}
                      onClick={() => deviceControls.onChangeLightStrip(lightStrip.id, { kelvin: opt.k })}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {noMainRoomLight && (
              <div className="inspector-device-ctrl">
                <div className="ctrl-status-row">
                  <span>{noMainRoomName}照明回路</span>
                  <button
                    className={`ctrl-pill-toggle ${noMainRoomLight.on ? 'active' : ''}`}
                    onClick={() => deviceControls.onToggleLight(noMainRoomLight.id)}
                  >
                    {noMainRoomLight.on ? '已开启' : '已关闭'}
                  </button>
                </div>
                <input
                  type="range"
                  className="ctrl-range"
                  min={0}
                  max={100}
                  value={noMainRoomLight.on ? Math.round(noMainRoomLight.brightness) : 0}
                  onChange={(e) =>
                    deviceControls.onChangeLight(noMainRoomLight.id, {
                      brightness: Number(e.target.value),
                    })
                  }
                />
                <div className="ctrl-btn-row">
                  {[
                    { label: '暖光', k: 2700 },
                    { label: '柔光', k: 3500 },
                    { label: '日光', k: 5000 },
                  ].map((opt) => (
                    <button
                      key={opt.k}
                      className={`ctrl-chip ${Math.abs(noMainRoomLight.kelvin - opt.k) < 450 ? 'active' : ''}`}
                      onClick={() =>
                        deviceControls.onChangeLight(noMainRoomLight.id, { kelvin: opt.k })
                      }
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {smartAcUnit && (
              <div className="inspector-device-ctrl">
                <div className="ctrl-status-row">
                  <span>{smartAcUnit.name}</span>
                  <button
                    className={`ctrl-pill-toggle ${smartAcUnit.on ? 'active' : ''}`}
                    onClick={() => deviceControls.onToggleAc(smartAcUnit.id)}
                  >
                    {smartAcUnit.on ? '运行中' : '已关机'}
                  </button>
                </div>
                <div className="ctrl-temp-row">
                  <button
                    className="ctrl-step-btn"
                    onClick={() =>
                      deviceControls.onChangeAc(smartAcUnit.id, {
                        targetTemp: smartAcUnit.targetTemp - 1,
                      })
                    }
                  >
                    −
                  </button>
                  <strong>{smartAcUnit.targetTemp}°C</strong>
                  <button
                    className="ctrl-step-btn"
                    onClick={() =>
                      deviceControls.onChangeAc(smartAcUnit.id, {
                        targetTemp: smartAcUnit.targetTemp + 1,
                      })
                    }
                  >
                    +
                  </button>
                </div>
                <div className="ctrl-btn-row">
                  {(
                    [
                      { m: 'cool', label: '制冷' },
                      { m: 'heat', label: '制热' },
                      { m: 'fan', label: '送风' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.m}
                      className={`ctrl-chip ${smartAcUnit.mode === opt.m ? 'active' : ''}`}
                      onClick={() => deviceControls.onChangeAc(smartAcUnit.id, { mode: opt.m })}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div
                  className="ctrl-btn-row"
                  style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}
                >
                  <button
                    type="button"
                    disabled={designModesLocked}
                    className={`ctrl-chip ${smartState.acDesignMode === 'central' ? 'active' : ''}`}
                    onClick={() => deviceControls.onChangeAcDesignMode('central')}
                  >
                    中央空调
                  </button>
                  <button
                    type="button"
                    disabled={designModesLocked}
                    className={`ctrl-chip ${smartState.acDesignMode === 'wall_split' ? 'active' : ''}`}
                    onClick={() => deviceControls.onChangeAcDesignMode('wall_split')}
                  >
                    挂机空调
                  </button>
                </div>
                {designStageHint && <div className="pop-stage-hint">{designStageHint}</div>}
              </div>
            )}

            {floorHeatingZone && (
              <div className="inspector-device-ctrl">
                <div className="ctrl-status-row">
                  <span>
                    {floorHeatingZone.on
                      ? `盘管供水 ${floorHeatingZone.waterTempC}°C`
                      : '待机保温 · 22°C'}
                  </span>
                  <button
                    className={`ctrl-pill-toggle ${floorHeatingZone.on ? 'active' : ''}`}
                    onClick={() => deviceControls.onToggleFloorHeating(floorHeatingZone.id)}
                  >
                    {floorHeatingZone.on ? '采暖中' : '已关闭'}
                  </button>
                </div>
                <div className="ctrl-temp-row">
                  <button
                    className="ctrl-step-btn"
                    onClick={() =>
                      deviceControls.onChangeFloorHeatingTemp(
                        floorHeatingZone.id,
                        floorHeatingZone.targetTemp - 1
                      )
                    }
                  >
                    −
                  </button>
                  <strong>{floorHeatingZone.targetTemp}°C</strong>
                  <button
                    className="ctrl-step-btn"
                    onClick={() =>
                      deviceControls.onChangeFloorHeatingTemp(
                        floorHeatingZone.id,
                        floorHeatingZone.targetTemp + 1
                      )
                    }
                  >
                    +
                  </button>
                </div>
                <div
                  className="ctrl-btn-row"
                  style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}
                >
                  <button
                    className={`ctrl-chip ${smartState.floorHeatingPipeVisible ? 'active' : ''}`}
                    onClick={() => deviceControls.onToggleFloorHeatingPipeVisible(true)}
                  >
                    透视盘管
                  </button>
                  <button
                    className={`ctrl-chip ${!smartState.floorHeatingPipeVisible ? 'active' : ''}`}
                    onClick={() => deviceControls.onToggleFloorHeatingPipeVisible(false)}
                  >
                    仅显热区
                  </button>
                </div>
              </div>
            )}
              </>
            )}
          </div>
        );
      })()}

      {selectedItem && (() => {
        const assetId = selectedItem.asset.id;
        const roomId = selectedItem.spec.roomId;
        const isLightOrSwitch =
          assetId === 'ceiling_light' ||
          assetId === 'pendant_light' ||
          assetId === 'panel_light_fixture' ||
          assetId === 'downlight_fixture' ||
          assetId === 'spotlight_fixture' ||
          assetId === 'track_light_bar' ||
          assetId === 'wall_light_fixture' ||
          assetId === 'switch_single' ||
          assetId === 'switch_double' ||
          assetId === 'switch_triple' ||
          assetId === 'switch_quad';
        const roomLight = isLightOrSwitch
          ? smartState.lights.find((l) => l.roomId === roomId) ?? smartState.lights[0]
          : undefined;
        const roomAc =
          assetId === 'ac_wall_indoor' || assetId === 'vrf_thermostat'
            ? smartState.acs.find((a) => a.roomId === roomId) ?? smartState.acs[0]
            : undefined;
        const roomTv =
          assetId === 'tv_wall'
            ? smartState.tvs.find((t) => t.itemId === selectedItem.spec.id) ??
              smartState.tvs.find((t) => t.roomId === roomId) ??
              smartState.tvs[0]
            : undefined;

        const applianceStatusNote: { label: string; value: string } | null = (() => {
          if (assetId === 'fridge_double') {
            return { label: '双循环温控', value: '冷藏 4°C · 冷冻 -18°C' };
          }
          if (assetId === 'washer_dryer') {
            return { label: '洗烘一体态', value: '智能柔烘待命 · 28W' };
          }
          if (assetId === 'range_hood') {
            return { label: '烟灶联动', value: '柔光照明开 · 自动巡航' };
          }
          if (assetId === 'toilet_standard') {
            return { label: '智能卫浴', value: '座圈恒温 36°C · 柔光夜灯' };
          }
          if (assetId === 'shower_set') {
            return { label: '恒温花洒', value: '预置水温 38°C · 顶喷就绪' };
          }
          if (assetId === 'smart_panel_10') {
            return { label: '10寸全屋中控屏', value: '多卡片主页在线 · 全屋情景/暖通/安防总控' };
          }
          if (assetId === 'smart_panel_4') {
            return { label: '4寸智能智慧屏', value: '86盒高清触控在线 · 语音与本屋情景直控' };
          }
          if (assetId === 'smart_control_panel') {
            return { label: '全屋中控枢纽', value: '触控屏在线 · 情景直控' };
          }
          if (assetId === 'smart_gateway' || assetId === 'weak_current_box') {
            return { label: '网关与中枢', value: 'Zigbee / Matter 在线' };
          }
          if (assetId === 'smart_speaker') {
            return { label: '语音助手', value: '远场拾音待命' };
          }
          if (assetId.startsWith('wifi_') || assetId === 'network_panel') {
            return {
              label: '全屋网络节点',
              value: assetId === 'network_panel' ? '超六类千兆链路就绪' : 'Wi-Fi 信号覆盖在线',
            };
          }
          if (assetId === 'distribution_box') {
            return {
              label: '全屋总回路',
              value: `实时总功率 ${(smartState.totalPowerW / 1000).toFixed(2)} kW`,
            };
          }
          if (assetId.startsWith('socket_')) {
            return { label: '智能计量插座', value: '220V 供电正常' };
          }
          return null;
        })();

        return (
          <div className="hud-inspector-compact glass-card">
            <div className="inspector-head">
              <div>
                <div className="inspector-cat">
                  {selectedEeveePoint
                    ? `点位编号 · ${selectedEeveePoint.pointCode || selectedEeveePoint.pointId}`
                    : `${CATEGORY_LABELS[selectedItem.asset.category]} · ${
                        isHostEmbedded ? '白模空间配景' : selectedItem.asset.id
                      }`}
                </div>
                <div className="inspector-title">
                  {selectedEeveePoint?.productName ??
                    selectedItem.spec.label ??
                    selectedItem.asset.nameZh}
                </div>
              </div>
              <button className="close-mini" onClick={onClearSelection} aria-label="关闭">
                <X size={15} />
              </button>
            </div>

            {/* 来自 Eevee 点位图/报价单的真实设备档案（墙体/门窗/家具不匹配商品） */}
            {selectedEeveePoint && renderEeveePointQuoteCard(selectedEeveePoint)}

            {/* 吸顶灯 / 吊灯 / 开关直控面板 */}
            {roomLight && deviceControls && (
              <div className="inspector-device-ctrl">
                <div className="ctrl-status-row">
                  <span>{roomLight.name}</span>
                  <button
                    className={`ctrl-pill-toggle ${roomLight.on ? 'active' : ''}`}
                    onClick={() => deviceControls.onToggleLight(roomLight.id)}
                  >
                    {roomLight.on ? '已开启' : '已关闭'}
                  </button>
                </div>
                <input
                  type="range"
                  className="ctrl-range"
                  min={0}
                  max={100}
                  value={roomLight.on ? Math.round(roomLight.brightness) : 0}
                  onChange={(e) =>
                    deviceControls.onChangeLight(roomLight.id, {
                      brightness: Number(e.target.value),
                    })
                  }
                />
                <div className="ctrl-btn-row">
                  {[
                    { label: '暖光 2700K', k: 2700 },
                    { label: '柔光 3500K', k: 3500 },
                    { label: '日光 5000K', k: 5000 },
                  ].map((opt) => (
                    <button
                      key={opt.k}
                      className={`ctrl-chip ${Math.abs(roomLight.kelvin - opt.k) < 400 ? 'active' : ''}`}
                      onClick={() => deviceControls.onChangeLight(roomLight.id, { kelvin: opt.k })}
                    >
                      {opt.label.split(' ')[0]}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 壁挂空调直控面板 */}
            {roomAc && deviceControls && (
              <div className="inspector-device-ctrl">
                <div className="ctrl-status-row">
                  <span>{roomAc.name}</span>
                  <button
                    className={`ctrl-pill-toggle ${roomAc.on ? 'active' : ''}`}
                    onClick={() => deviceControls.onToggleAc(roomAc.id)}
                  >
                    {roomAc.on ? '运行中' : '已关机'}
                  </button>
                </div>
                <div className="ctrl-temp-row">
                  <button
                    className="ctrl-step-btn"
                    onClick={() =>
                      deviceControls.onChangeAc(roomAc.id, { targetTemp: roomAc.targetTemp - 1 })
                    }
                  >
                    −
                  </button>
                  <strong>{roomAc.targetTemp}°C</strong>
                  <button
                    className="ctrl-step-btn"
                    onClick={() =>
                      deviceControls.onChangeAc(roomAc.id, { targetTemp: roomAc.targetTemp + 1 })
                    }
                  >
                    +
                  </button>
                </div>
                <div className="ctrl-btn-row">
                  {(
                    [
                      ['cool', '制冷'],
                      ['heat', '制热'],
                      ['fan', '送风'],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      className={`ctrl-chip ${roomAc.mode === m ? 'active' : ''}`}
                      onClick={() => deviceControls.onChangeAc(roomAc.id, { mode: m })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div
                  className="ctrl-btn-row"
                  style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}
                >
                  <button
                    type="button"
                    disabled={designModesLocked}
                    className={`ctrl-chip ${smartState.acDesignMode === 'central' ? 'active' : ''}`}
                    onClick={() => deviceControls.onChangeAcDesignMode('central')}
                  >
                    中央空调
                  </button>
                  <button
                    type="button"
                    disabled={designModesLocked}
                    className={`ctrl-chip ${smartState.acDesignMode === 'wall_split' ? 'active' : ''}`}
                    onClick={() => deviceControls.onChangeAcDesignMode('wall_split')}
                  >
                    挂机空调
                  </button>
                </div>
                {designStageHint && <div className="pop-stage-hint">{designStageHint}</div>}
              </div>
            )}

            {/* 电视直控面板 */}
            {roomTv && deviceControls && (
              <div className="inspector-device-ctrl">
                <div className="ctrl-status-row">
                  <span>{roomTv.name}</span>
                  <strong className={roomTv.on ? 'accent-text' : ''}>
                    {roomTv.on ? '影院播放中 · 145W' : '待机休眠 · 2W'}
                  </strong>
                </div>
                <button
                  className={`ctrl-primary-btn ${roomTv.on ? 'active' : ''}`}
                  onClick={() => deviceControls.onToggleTv(roomTv.id)}
                >
                  {roomTv.on ? '关闭电视' : '开启影院模式'}
                </button>
              </div>
            )}

            {/* 智能家电/卫浴/电箱实时状态 */}
            {applianceStatusNote && (
              <div className="inspector-device-ctrl">
                <div className="ctrl-status-row">
                  <span>{applianceStatusNote.label}</span>
                  <strong className="accent-text">{applianceStatusNote.value}</strong>
                </div>
              </div>
            )}

            <div className="inspector-grid">
              <div className="kv">
                <span>尺寸 (mm)</span>
                <strong>
                  {selectedItem.size.width}×{selectedItem.size.depth}×{selectedItem.size.height}
                </strong>
              </div>
              <div className="kv">
                <span>标高</span>
                <strong className="accent-text">{Math.round(selectedItem.elevationMm)} mm</strong>
              </div>
              <div className="kv full">
                <span>定位规则</span>
                <strong>{selectedItem.placementSummary}</strong>
              </div>
            </div>
            {!isShareView && onChangeItemColor && (
              <div className="inspector-color-row">
                <div className="inspector-color-head">
                  <span>单件独立配色</span>
                  {selectedItemColor && (
                    <button
                      className="inspector-reset-color"
                      onClick={() => onChangeItemColor(selectedItem.spec.id, null)}
                    >
                      恢复品类默认
                    </button>
                  )}
                </div>
                <div className="inspector-swatches">
                  {[
                    { label: '棉麻奶白', hex: '#f0efec' },
                    { label: '云白羊羔绒', hex: '#e0dfdb' },
                    { label: '白蜡浅木', hex: '#beb4a5' },
                    { label: '烟熏胡桃', hex: '#6f665f' },
                    { label: '烟熏藕粉', hex: '#998288' },
                    { label: '鼠尾草青', hex: '#76928c' },
                    { label: '苔藓柔绿', hex: '#85957f' },
                    { label: '烟熏钛灰', hex: '#484c52' },
                  ].map((sw) => (
                    <button
                      key={sw.hex}
                      type="button"
                      className={`swatch-dot ${selectedItemColor?.toLowerCase() === sw.hex ? 'active' : ''}`}
                      style={{ background: sw.hex }}
                      title={sw.label}
                      aria-label={`单件配色：${sw.label}`}
                      onClick={() => onChangeItemColor(selectedItem.spec.id, sw.hex)}
                    />
                  ))}
                  <label className="swatch-custom" title="自定义色盘">
                    <input
                      type="color"
                      value={selectedItemColor ?? '#76928c'}
                      onChange={(e) => onChangeItemColor(selectedItem.spec.id, e.target.value)}
                    />
                    <span>+</span>
                  </label>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* 独立分享链接生成器弹窗 */}
      {modal === 'share' && (
        <ShareLinkModal
          planId={compiled.spec.meta.id}
          planName={compiled.spec.meta.name}
          currentTheme={theme}
          currentWeather={weather}
          currentLightingDesignMode={smartState.lightingDesignMode}
          currentAcDesignMode={smartState.acDesignMode}
          currentQuality={qualityProfile}
          onClose={() => setModal(null)}
        />
      )}

      {/* 弹窗：JSON 实时编辑 / AI 精简协议字典 / 国标速查表 */}
      {modal && modal !== 'share' && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal-panel glass-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <div className="modal-title">
                  {modal === 'json' && '户型声明式 JSON 实时编辑（Zod 校验）'}
                  {modal === 'manifest' && '面向识图 AI 的极简模型与标准字典'}
                  {modal === 'standards' && '中国住宅室内 & 强弱电常用规范库（mm）'}
                </div>
                <div className="modal-sub">
                  {modal === 'json' && '修改任意墙体、门窗或标准件，点击应用即刻重建 3D 智控沙盘'}
                  {modal === 'manifest' &&
                    `共 ${ALL_ASSETS.length} 个标准模型 + ${ALL_ZONE_PRESETS.length} 个房间套组 · 约 ${Math.round(aiManifestText.length / 3.2)} tokens`}
                  {modal === 'standards' && '所有构件默认自动应用以下国标标高与尺寸'}
                </div>
              </div>
              <button className="close-mini" onClick={() => setModal(null)}>
                <X size={18} />
              </button>
            </div>

            {modal === 'json' && (
              <div className="modal-body">
                <textarea
                  className="code-textarea"
                  value={jsonDraft}
                  onChange={(e) => setJsonDraft(e.target.value)}
                  spellCheck={false}
                />
                {jsonError && <div className="json-error">{jsonError}</div>}
                <div className="modal-actions">
                  <button className="btn-secondary" onClick={() => copyText(jsonDraft)}>
                    <Copy size={14} /> {copied ? '已复制' : '复制 JSON'}
                  </button>
                  <button className="btn-primary" onClick={handleApplyJson}>
                    校验并重新渲染 3D
                  </button>
                </div>
              </div>
            )}

            {modal === 'manifest' && (
              <div className="modal-body">
                <pre className="code-pre">{aiManifestText}</pre>
                <div className="modal-actions">
                  <button className="btn-primary" onClick={() => copyText(aiManifestText)}>
                    <Copy size={14} /> {copied ? '已复制 AI 字典' : '复制给下游识图 AI'}
                  </button>
                </div>
              </div>
            )}

            {modal === 'standards' && (
              <div className="modal-body standards-scroll">
                {(['architecture', 'mep', 'ergonomics'] as const).map((group) => (
                  <div key={group} className="std-section">
                    <h4>
                      {group === 'architecture'
                        ? '一、建筑结构标准 (architecture)'
                        : group === 'mep'
                          ? '二、强弱电与暖通标高 (mep)'
                          : '三、家具与动线人体工学 (ergonomics)'}
                    </h4>
                    <div className="std-grid">
                      {Object.entries(DEFAULT_RESIDENTIAL_STANDARDS[group]).map(([k, v]) => {
                        const path = `${group}.${k}`;
                        return (
                          <div key={path} className="std-row">
                            <span className="std-name">{STANDARD_LABELS[path] ?? k}</span>
                            <code className="std-key">{path}</code>
                            <strong className="std-val">{v} mm</strong>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, Lock, ShieldCheck, Sliders, Sparkles, X } from 'lucide-react';
import type { AcDesignMode, LightingDesignMode, StudioTheme, WeatherType } from '../core/types';
import type { RenderQualityProfile } from './FloorPlanViewport';

export interface ShareLinkModalProps {
  planId: string;
  planName: string;
  currentTheme: StudioTheme;
  currentWeather?: WeatherType;
  currentLightingDesignMode?: LightingDesignMode;
  currentAcDesignMode?: AcDesignMode;
  currentQuality: RenderQualityProfile;
  onClose: () => void;
}

const THEME_OPTS = [['sunny', '日间'], ['sunset', '黄昏'], ['night', '夜晚'], ['mist', '晨曦']] as const;
const WEATHER_OPTS = [['clear', '晴'], ['cloudy', '云'], ['rain', '雨'], ['snow', '雪']] as const;
const LIGHT_OPTS = [['main_light', '有主灯'], ['no_main_light', '无主灯']] as const;
const AC_OPTS = [['central', '中央空调'], ['wall_split', '挂机空调']] as const;
const PERF_OPTS = [['auto', '自动适配'], ['high', '高画质'], ['balanced', '均衡'], ['lite', '移动省电']] as const;

function SegField<T extends string>({
  label,
  value,
  options,
  segClass = '',
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  segClass?: string;
  onChange: (v: T) => void;
}) {
  return (
    <div className="share-field">
      <span>{label}</span>
      <div className={`pop-seg ${segClass}`}>
        {options.map(([id, text]) => (
          <button key={id} type="button" className={value === id ? 'active' : ''} onClick={() => onChange(id)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

export const ShareLinkModal: React.FC<ShareLinkModalProps> = ({
  planId, planName, currentTheme, currentWeather = 'clear',
  currentLightingDesignMode = 'main_light', currentAcDesignMode = 'central', currentQuality, onClose,
}) => {
  const [title, setTitle] = useState(`${planName.split('·')[0].trim()} · 3D 智控空间`);
  const [permission, setPermission] = useState<'sandbox' | 'control' | 'view'>('sandbox');
  const [theme, setTheme] = useState<StudioTheme>(currentTheme);
  const [weather, setWeather] = useState<WeatherType>(currentWeather);
  const [lightingMode, setLightingMode] = useState<LightingDesignMode>(currentLightingDesignMode);
  const [acMode, setAcMode] = useState<AcDesignMode>(currentAcDesignMode);
  const [perf, setPerf] = useState<RenderQualityProfile>(currentQuality);
  const [wsEndpoint, setWsEndpoint] = useState('');
  const [copied, setCopied] = useState(false);

  const demoToken = useMemo(() => `eevee_${planId.slice(0, 8)}_${Math.random().toString(36).slice(2, 8)}`, [planId]);

  const shareUrl = useMemo(() => {
    const origin = typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '/';
    const params = new URLSearchParams({ share: demoToken, perm: permission, plan: planId, theme });
    if (weather !== 'clear') params.set('weather', weather);
    if (lightingMode !== 'main_light') params.set('lighting', lightingMode);
    if (acMode !== 'central') params.set('ac', acMode);
    if (perf !== 'auto') params.set('perf', perf);
    if (title.trim()) params.set('title', title.trim());
    if (wsEndpoint.trim()) params.set('ws', wsEndpoint.trim());
    return `${origin}?${params.toString()}`;
  }, [demoToken, permission, planId, theme, weather, lightingMode, acMode, perf, title, wsEndpoint]);

  const handleCopy = () => {
    navigator.clipboard?.writeText(shareUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel share-modal-panel glass-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="modal-title">生成客户独立 3D 分享页</div>
            <div className="modal-sub">隐藏全部工程调试工具，仅保留纯净 3D 智控展厅视图；生产环境由 Eevee 签发短期 Token 代理 Home Assistant</div>
          </div>
          <button className="close-mini" onClick={onClose} aria-label="关闭"><X size={18} /></button>
        </div>

        <div className="share-form">
          <label className="share-field">
            <span>客户展示标题</span>
            <input type="text" className="share-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如：林先生的家 · 3D 智控空间" />
          </label>

          <div className="share-field">
            <span>访问权限</span>
            <div className="share-perm-grid">
              <button type="button" className={`share-perm-card ${permission === 'sandbox' ? 'active' : ''}`} onClick={() => setPermission('sandbox')}>
                <Sparkles size={15} />
                <div><strong>3D 沙盒试玩（推荐）</strong><small>业主可自由试开关灯、拉窗帘、切 5 套场景，纯前端零回写</small></div>
              </button>
              <button type="button" className={`share-perm-card ${permission === 'control' ? 'active' : ''}`} onClick={() => setPermission('control')}>
                <Sliders size={15} />
                <div><strong>可实时控设备</strong><small>连接网关时可触发真实设备（走乐观动效 + HA 回执）</small></div>
              </button>
              <button type="button" className={`share-perm-card ${permission === 'view' ? 'active' : ''}`} onClick={() => setPermission('view')}>
                <Lock size={15} />
                <div><strong>仅实时查看（只读）</strong><small>可旋转 3D 与查看温湿度/功耗/安防状态，防止误触开关</small></div>
              </button>
            </div>
          </div>

          <div className="share-row-2">
            <SegField label="默认日照时段" value={theme} options={THEME_OPTS} segClass="share-seg-4" onChange={setTheme} />
            <SegField label="默认天气氛围" value={weather} options={WEATHER_OPTS} segClass="share-seg-4" onChange={setWeather} />
          </div>
          <div className="share-row-2">
            <SegField label="预设照明方案" value={lightingMode} options={LIGHT_OPTS} onChange={setLightingMode} />
            <SegField label="预设空调方案" value={acMode} options={AC_OPTS} onChange={setAcMode} />
          </div>
          <SegField label="渲染性能档位" value={perf} options={PERF_OPTS} segClass="share-seg-4" onChange={setPerf} />

          <label className="share-field">
            <span>Eevee 实时网关 WebSocket（可选，留空走本地演示）</span>
            <input type="text" className="share-input share-input-mono" value={wsEndpoint} onChange={(e) => setWsEndpoint(e.target.value)} placeholder="例如：wss://eevee.yourdomain.com/ws/twin?token=..." />
          </label>

          <div className="share-url-box">
            <div className="share-url-label"><ShieldCheck size={13} /> 独立客户分享链接</div>
            <div className="share-url-text">{shareUrl}</div>
          </div>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={handleCopy}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? '已复制分享链接' : '复制链接'}
          </button>
          <a className="btn-primary share-open-link" href={shareUrl} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={14} /> 新窗口预览客户视角
          </a>
        </div>
      </div>
    </div>
  );
};

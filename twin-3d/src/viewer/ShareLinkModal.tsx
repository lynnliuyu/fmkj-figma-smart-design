import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, Lock, ShieldCheck, Sliders, X } from 'lucide-react';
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

export const ShareLinkModal: React.FC<ShareLinkModalProps> = ({
  planId,
  planName,
  currentTheme,
  currentWeather = 'clear',
  currentLightingDesignMode = 'main_light',
  currentAcDesignMode = 'central',
  currentQuality,
  onClose,
}) => {
  const [title, setTitle] = useState(`${planName.split('·')[0].trim()} · 3D 智控空间`);
  const [permission, setPermission] = useState<'control' | 'view'>('control');
  const [theme, setTheme] = useState<StudioTheme>(currentTheme);
  const [weather, setWeather] = useState<WeatherType>(currentWeather);
  const [lightingMode, setLightingMode] = useState<LightingDesignMode>(currentLightingDesignMode);
  const [acMode, setAcMode] = useState<AcDesignMode>(currentAcDesignMode);
  const [perf, setPerf] = useState<RenderQualityProfile>(currentQuality);
  const [wsEndpoint, setWsEndpoint] = useState('');
  const [copied, setCopied] = useState(false);

  // 本地演示生成短签令牌；接入 Eevee 后端时由服务端签发带过期时间与可吊销的 Share Token
  const demoToken = useMemo(() => {
    const rand = Math.random().toString(36).slice(2, 8);
    return `eevee_${planId.slice(0, 8)}_${rand}`;
  }, [planId]);

  const shareUrl = useMemo(() => {
    const origin =
      typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '/';
    const params = new URLSearchParams();
    params.set('share', demoToken);
    params.set('perm', permission);
    params.set('plan', planId);
    params.set('theme', theme);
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
            <div className="modal-sub">
              隐藏全部工程调试工具，仅保留纯净 3D 智控展厅视图；生产环境由 Eevee 签发短期 Token 代理 Home Assistant
            </div>
          </div>
          <button className="close-mini" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="share-form">
          <label className="share-field">
            <span>客户展示标题</span>
            <input
              type="text"
              className="share-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：林先生的家 · 3D 智控空间"
            />
          </label>

          <div className="share-field">
            <span>访问权限</span>
            <div className="share-perm-grid">
              <button
                type="button"
                className={`share-perm-card ${permission === 'control' ? 'active' : ''}`}
                onClick={() => setPermission('control')}
              >
                <Sliders size={15} />
                <div>
                  <strong>可实时控设备</strong>
                  <small>客户可触发灯光/窗帘/空调/场景（走乐观动效 + HA 回执）</small>
                </div>
              </button>
              <button
                type="button"
                className={`share-perm-card ${permission === 'view' ? 'active' : ''}`}
                onClick={() => setPermission('view')}
              >
                <Lock size={15} />
                <div>
                  <strong>仅实时查看（只读）</strong>
                  <small>可旋转 3D 与查看温湿度/功耗/安防状态，防止误触开关</small>
                </div>
              </button>
            </div>
          </div>

          <div className="share-row-2">
            <div className="share-field">
              <span>默认日照时段</span>
              <div className="pop-seg share-seg-4">
                {(
                  [
                    { id: 'sunny', label: '日间' },
                    { id: 'sunset', label: '黄昏' },
                    { id: 'night', label: '夜晚' },
                    { id: 'mist', label: '晨曦' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={theme === m.id ? 'active' : ''}
                    onClick={() => setTheme(m.id)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="share-field">
              <span>默认天气氛围</span>
              <div className="pop-seg share-seg-5">
                {(
                  [
                    { id: 'clear', label: '晴' },
                    { id: 'cloudy', label: '云' },
                    { id: 'rain', label: '雨' },
                    { id: 'snow', label: '雪' },
                    { id: 'fog', label: '雾' },
                  ] as const
                ).map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    className={weather === w.id ? 'active' : ''}
                    onClick={() => setWeather(w.id)}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="share-row-2">
            <div className="share-field">
              <span>预设照明方案</span>
              <div className="pop-seg">
                <button
                  type="button"
                  className={lightingMode === 'main_light' ? 'active' : ''}
                  onClick={() => setLightingMode('main_light')}
                >
                  有主灯
                </button>
                <button
                  type="button"
                  className={lightingMode === 'no_main_light' ? 'active' : ''}
                  onClick={() => setLightingMode('no_main_light')}
                >
                  无主灯
                </button>
              </div>
            </div>

            <div className="share-field">
              <span>预设空调方案</span>
              <div className="pop-seg">
                <button
                  type="button"
                  className={acMode === 'central' ? 'active' : ''}
                  onClick={() => setAcMode('central')}
                >
                  中央空调
                </button>
                <button
                  type="button"
                  className={acMode === 'wall_split' ? 'active' : ''}
                  onClick={() => setAcMode('wall_split')}
                >
                  挂机空调
                </button>
              </div>
            </div>
          </div>

          <div className="share-field">
            <span>渲染性能档位</span>
            <div className="pop-seg share-seg-4">
              {(
                [
                  { id: 'auto', label: '自动适配' },
                  { id: 'high', label: '高画质' },
                  { id: 'balanced', label: '均衡' },
                  { id: 'lite', label: '移动省电' },
                ] as const
              ).map((q) => (
                <button
                  key={q.id}
                  type="button"
                  className={perf === q.id ? 'active' : ''}
                  onClick={() => setPerf(q.id)}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>

          <label className="share-field">
            <span>Eevee 实时网关 WebSocket（可选，留空走本地演示）</span>
            <input
              type="text"
              className="share-input share-input-mono"
              value={wsEndpoint}
              onChange={(e) => setWsEndpoint(e.target.value)}
              placeholder="例如：wss://eevee.yourdomain.com/ws/twin?token=..."
            />
          </label>

          <div className="share-url-box">
            <div className="share-url-label">
              <ShieldCheck size={13} /> 独立客户分享链接
            </div>
            <div className="share-url-text">{shareUrl}</div>
          </div>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={handleCopy}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? '已复制分享链接' : '复制链接'}
          </button>
          <a
            className="btn-primary share-open-link"
            href={shareUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ExternalLink size={14} /> 新窗口预览客户视角
          </a>
        </div>
      </div>
    </div>
  );
};

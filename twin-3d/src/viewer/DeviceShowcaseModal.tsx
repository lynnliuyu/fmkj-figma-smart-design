import React, { useEffect, useRef } from 'react';
import { Power, RotateCcw, X } from 'lucide-react';
import { DeviceShowcaseStageController } from './deviceShowcaseController';
import type { DeviceShowcaseSnapshot } from './deviceShowcaseState';
import './deviceShowcase.css';

export interface DeviceShowcaseModalProps {
  snapshot: DeviceShowcaseSnapshot;
  onToggleDevice: () => void;
  onClose: () => void;
}

export const DeviceShowcaseModal: React.FC<DeviceShowcaseModalProps> = ({
  snapshot,
  onToggleDevice,
  onClose,
}) => {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<DeviceShowcaseStageController | null>(null);

  // 挂载单一持久化 3D 棚拍特写画布；仅在关闭窗口卸载时彻底释放 GPU 资源与 WebGL 上下文
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;
    const ctrl = new DeviceShowcaseStageController(host);
    controllerRef.current = ctrl;
    const win = window as unknown as Record<string, unknown>;
    win.__TWIN3D_SHOWCASE__ = {
      getStats: () => ctrl.getStats(),
      replayFx: () => ctrl.replayFx(),
    };
    return () => {
      delete win.__TWIN3D_SHOWCASE__;
      ctrl.dispose();
      controllerRef.current = null;
    };
  }, []);

  // 连续点击不同设备原位平滑切换，或同步当前设备运行态
  useEffect(() => {
    controllerRef.current?.setTarget(snapshot);
  }, [snapshot]);

  // Esc 快捷键关闭特写橱窗
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const handleReplay = () => {
    controllerRef.current?.replayFx();
  };

  return (
    <aside
      className="dsm-card"
      role="dialog"
      aria-modal="false"
      aria-label={`${snapshot.roomNameZh} ${snapshot.titleZh} 3D 特写`}
      data-slot="device-showcase-modal"
      data-device-key={snapshot.key}
      data-device-asset={snapshot.assetId}
      data-device-active={snapshot.active ? 'true' : 'false'}
      style={{ '--dsm-accent': snapshot.accentHex } as React.CSSProperties}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <header className="dsm-header">
        <div className="dsm-title-block">
          <div className="dsm-meta-row">
            <span className="dsm-room-chip" data-role="showcase-room">
              {snapshot.roomNameZh}
            </span>
            <span
              className={`dsm-status-chip${snapshot.active ? ' is-active' : ''}`}
              data-role="showcase-status"
            >
              <span className="dsm-status-dot" aria-hidden="true" />
              <span>{snapshot.statusBadgeZh}</span>
            </span>
          </div>
          <h3 className="dsm-title" data-role="showcase-title" title={snapshot.titleZh}>
            {snapshot.titleZh}
          </h3>
        </div>
        <button
          type="button"
          className="dsm-close-btn"
          data-action="showcase-close"
          onClick={onClose}
          aria-label="关闭设备特写窗口"
          title="关闭 (Esc)"
        >
          <X size={16} />
        </button>
      </header>

      <div className="dsm-stage-wrap" data-role="showcase-stage">
        <div ref={canvasHostRef} className="dsm-canvas-host" />
        <div className="dsm-stage-hint" aria-hidden="true">
          360° 拖拽 · 滚轮缩放
        </div>
      </div>

      <footer className="dsm-footer">
        <div className="dsm-actions">
          <button
            type="button"
            className={`dsm-btn-primary${snapshot.active ? ' is-active' : ''}`}
            data-action="showcase-toggle"
            disabled={!snapshot.canToggle}
            onClick={onToggleDevice}
          >
            <Power size={14} />
            <span>{snapshot.toggleActionLabelZh}</span>
          </button>
          <button
            type="button"
            className="dsm-btn-secondary"
            data-action="showcase-replay"
            onClick={handleReplay}
          >
            <RotateCcw size={14} />
            <span>重播动效</span>
          </button>
        </div>
        <p className="dsm-desc" data-role="showcase-desc">
          {snapshot.descriptionZh}
        </p>
      </footer>
    </aside>
  );
};

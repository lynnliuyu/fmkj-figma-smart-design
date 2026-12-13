import React, { useEffect, useRef, useState } from 'react';
import { Crosshair, ExternalLink, GripHorizontal, Power, RotateCcw, X } from 'lucide-react';
import type { EeveeCompiledPointMeta } from '../eevee';
import { DeviceShowcaseStageController } from './deviceShowcaseController';
import type { DeviceShowcaseSnapshot } from './deviceShowcaseState';
import './deviceShowcase.css';

export interface ShowcaseDragPosition {
  x: number;
  y: number;
}

/**
 * 将特写浮窗拖拽坐标安全夹紧在视口内（四周留出安全边距，永不拖出屏幕丢失关闭按钮）。
 */
export function clampShowcaseDragPosition(
  x: number,
  y: number,
  cardWidth: number,
  cardHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 10
): ShowcaseDragPosition {
  const maxX = Math.max(margin, viewportWidth - cardWidth - margin);
  const maxY = Math.max(margin, viewportHeight - cardHeight - margin);
  return {
    x: Math.round(Math.min(maxX, Math.max(margin, x))),
    y: Math.round(Math.min(maxY, Math.max(margin, y))),
  };
}

export interface DeviceShowcaseModalProps {
  snapshot: DeviceShowcaseSnapshot;
  eeveePoint?: EeveeCompiledPointMeta | null;
  onOpenQuoteItem?: (meta: EeveeCompiledPointMeta) => void;
  onJumpTo2dPoint?: (meta: EeveeCompiledPointMeta) => void;
  onToggleDevice: () => void;
  onClose: () => void;
}

export const DeviceShowcaseModal: React.FC<DeviceShowcaseModalProps> = ({
  snapshot,
  eeveePoint = null,
  onOpenQuoteItem,
  onJumpTo2dPoint,
  onToggleDevice,
  onClose,
}) => {
  const cardRef = useRef<HTMLElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<DeviceShowcaseStageController | null>(null);
  const [dragPos, setDragPos] = useState<ShowcaseDragPosition | null>(null);
  const [thumbFailedUrl, setThumbFailedUrl] = useState<string | null>(null);
  const dragSessionRef = useRef<{
    pointerId: number;
    offsetX: number;
    offsetY: number;
    cardW: number;
    cardH: number;
  } | null>(null);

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

  // 视口缩放时重新夹紧已拖拽坐标，手机端自动恢复贴底抽屉
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth <= 640) {
        setDragPos(null);
        return;
      }
      setDragPos((prev) => {
        if (!prev || !cardRef.current) return prev;
        const rect = cardRef.current.getBoundingClientRect();
        return clampShowcaseDragPosition(
          prev.x,
          prev.y,
          rect.width || 284,
          rect.height || 292,
          window.innerWidth,
          window.innerHeight
        );
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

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

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    if (e.button !== 0 || window.innerWidth <= 640) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button')) return;
    const card = cardRef.current;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    dragSessionRef.current = {
      pointerId: e.pointerId,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      cardW: rect.width,
      cardH: rect.height,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const clamped = clampShowcaseDragPosition(
      e.clientX - session.offsetX,
      e.clientY - session.offsetY,
      session.cardW,
      session.cardH,
      window.innerWidth,
      window.innerHeight
    );
    setDragPos(clamped);
  };

  const handleHeaderPointerEnd = (e: React.PointerEvent<HTMLElement>) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== e.pointerId) return;
    e.stopPropagation();
    dragSessionRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleReplay = () => {
    controllerRef.current?.replayFx();
  };

  const inlineStyle: React.CSSProperties = {
    '--dsm-accent': snapshot.accentHex,
    ...(dragPos ? { left: `${dragPos.x}px`, top: `${dragPos.y}px` } : {}),
  } as React.CSSProperties;

  return (
    <aside
      ref={cardRef}
      className={`dsm-card dsm-liquid-glass${dragPos ? ' is-dragged' : ''}`}
      role="dialog"
      aria-modal="false"
      aria-label={`${snapshot.roomNameZh} ${snapshot.titleZh} 3D 特写`}
      data-slot="device-showcase-modal"
      data-surface="liquid-glass"
      data-device-key={snapshot.key}
      data-device-asset={snapshot.assetId}
      data-device-active={snapshot.active ? 'true' : 'false'}
      style={inlineStyle}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <header
        className="dsm-header"
        data-role="showcase-drag-handle"
        title="拖拽标题栏可自由挪动位置（双击复位）"
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={handleHeaderPointerEnd}
        onPointerCancel={handleHeaderPointerEnd}
        onDoubleClick={() => setDragPos(null)}
      >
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
          <div className="dsm-title-row">
            <span className="dsm-drag-grip" aria-hidden="true">
              <GripHorizontal size={12} />
            </span>
            <h3 className="dsm-title" data-role="showcase-title" title={snapshot.titleZh}>
              {snapshot.titleZh}
            </h3>
          </div>
        </div>
        <button
          type="button"
          className="dsm-close-btn"
          data-action="showcase-close"
          onClick={onClose}
          aria-label="关闭设备特写窗口"
          title="关闭 (Esc)"
        >
          <X size={14} />
        </button>
      </header>

      <div className="dsm-stage-wrap" data-role="showcase-stage">
        <div ref={canvasHostRef} className="dsm-canvas-host" />
        <div className="dsm-stage-hint" aria-hidden="true">
          360° 拖拽 · 滚轮缩放
        </div>
      </div>

      <footer className="dsm-footer">
        {eeveePoint && (
          <div className="dsm-eevee-meta" data-slot="showcase-eevee-meta">
            <div className="dsm-eevee-product-row">
              {eeveePoint.productImageUrl && thumbFailedUrl !== eeveePoint.productImageUrl && (
                <img
                  className="dsm-eevee-thumb"
                  data-role="showcase-product-thumb"
                  src={eeveePoint.productImageUrl}
                  alt={eeveePoint.productName ?? eeveePoint.deviceLabel}
                  loading="lazy"
                  onError={() => setThumbFailedUrl(eeveePoint.productImageUrl ?? null)}
                />
              )}
              <div className="dsm-eevee-product-info">
                {(eeveePoint.brandName || eeveePoint.productModel || eeveePoint.pointCode) && (
                  <div className="dsm-eevee-spec-row">
                    {eeveePoint.brandName && (
                      <span className="dsm-eevee-brand" data-role="showcase-brand">
                        {eeveePoint.brandName}
                      </span>
                    )}
                    {eeveePoint.productModel && (
                      <span
                        className="dsm-eevee-model"
                        data-role="showcase-model"
                        title={eeveePoint.productModel}
                      >
                        {eeveePoint.productModel}
                      </span>
                    )}
                    {!eeveePoint.productModel && eeveePoint.pointCode && (
                      <span className="dsm-eevee-model" data-role="showcase-model">
                        {eeveePoint.pointCode}
                      </span>
                    )}
                  </div>
                )}
                <div className="dsm-eevee-meta-items">
                  {typeof eeveePoint.unitPrice === 'number' && Number.isFinite(eeveePoint.unitPrice) ? (
                    <span
                      className="dsm-eevee-pill"
                      data-role="showcase-price"
                      data-quote-state="priced"
                    >
                      <span>单价</span>
                      <strong>¥{eeveePoint.unitPrice.toLocaleString('zh-CN')}</strong>
                    </span>
                  ) : (
                    <span
                      className="dsm-eevee-pill is-pending"
                      data-role="showcase-price"
                      data-quote-state="pending"
                    >
                      <span>报价</span>
                      <strong>待报价</strong>
                    </span>
                  )}
                  {typeof eeveePoint.quoteQty === 'number' && eeveePoint.quoteQty > 0 && (
                    <span className="dsm-eevee-pill" data-role="showcase-qty">
                      <span>方案</span>
                      <strong>{eeveePoint.quoteQty} 件</strong>
                    </span>
                  )}
                  {typeof eeveePoint.stripLengthMm === 'number' && eeveePoint.stripLengthMm > 0 && (
                    <span className="dsm-eevee-pill">
                      <span>总长</span>
                      <strong>
                        {(eeveePoint.stripLengthMm / 1000).toFixed(2)} m
                        {eeveePoint.itemIds && eeveePoint.itemIds.length > 1
                          ? ` · ${eeveePoint.itemIds.length}段`
                          : ''}
                      </strong>
                    </span>
                  )}
                </div>
              </div>
            </div>
            {(onOpenQuoteItem || onJumpTo2dPoint) && (
              <div className="dsm-eevee-links">
                {onOpenQuoteItem && (
                  <button
                    type="button"
                    className="dsm-eevee-quote-btn"
                    data-action="showcase-open-quote"
                    onClick={() => onOpenQuoteItem(eeveePoint)}
                  >
                    <ExternalLink size={10} />
                    <span>在报价单中定位</span>
                  </button>
                )}
                {onJumpTo2dPoint && (
                  <button
                    type="button"
                    className="dsm-eevee-quote-btn is-secondary"
                    data-action="showcase-jump-2d-point"
                    onClick={() => onJumpTo2dPoint(eeveePoint)}
                  >
                    <Crosshair size={10} />
                    <span>跳转 2D 点位</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        <div className="dsm-actions">
          <button
            type="button"
            className={`dsm-btn-primary${snapshot.active ? ' is-active' : ''}`}
            data-action="showcase-toggle"
            disabled={!snapshot.canToggle}
            onClick={onToggleDevice}
          >
            <Power size={13} />
            <span>{snapshot.toggleActionLabelZh}</span>
          </button>
          <button
            type="button"
            className="dsm-btn-secondary"
            data-action="showcase-replay"
            onClick={handleReplay}
          >
            <RotateCcw size={13} />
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

import React, { useEffect, useRef, useState } from 'react';
import { Crosshair, ExternalLink, X } from 'lucide-react';
import type { EeveeCompiledPointMeta } from '../eevee';
import type { SmartHomeState } from '../smart/smartHomeTypes';
import { DeviceShowcaseStageController } from './deviceShowcaseController';
import type { DeviceShowcaseSnapshot } from './deviceShowcaseState';
import type { DirectDeviceControls } from './HudOverlay';
import type { HoloPalette } from './showcaseHoloPedestal';
import './deviceShowcase.css';

export interface ShowcaseDragPosition {
  x: number;
  y: number;
}

/**
 * 将特写浮窗拖拽坐标安全夹紧在视口内（四周留出安全边距，永不拖出屏幕丢失关闭按钮）。
 * `minTop` 为顶部导航栏限位（#550：禁止拖进顶栏被遮挡），缺省与 `margin` 相同。
 */
export function clampShowcaseDragPosition(
  x: number,
  y: number,
  cardWidth: number,
  cardHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 10,
  minTop = margin
): ShowcaseDragPosition {
  const maxX = Math.max(margin, viewportWidth - cardWidth - margin);
  const maxY = Math.max(minTop, viewportHeight - cardHeight - margin);
  return {
    x: Math.round(Math.min(maxX, Math.max(margin, x))),
    y: Math.round(Math.min(maxY, Math.max(minTop, y))),
  };
}

/** 读取 CSS 在当前嵌入形态下声明的顶栏安全距（`--dsm-top-inset`，px）。 */
function readShowcaseTopInset(el: HTMLElement): number {
  const value = parseFloat(getComputedStyle(el).getPropertyValue('--dsm-top-inset'));
  return Number.isFinite(value) ? value : 10;
}

/** 日间浅底主题（sunny / mist）用暖铜金 + 石墨全息配色，其余用夜间冰青 + 香槟金。 */
export function resolveShowcaseHoloPalette(shellClassName: string): HoloPalette {
  return /\btheme-(sunny|mist)\b/.test(shellClassName) ? 'day' : 'night';
}

export interface DeviceShowcaseModalProps {
  snapshot: DeviceShowcaseSnapshot;
  /** 兼容外部调用签名保留（#560 起单体 3D 特写不再展示开关/滑块控制按钮） */
  smartState?: SmartHomeState;
  /** 兼容外部调用签名保留 */
  controls?: Pick<DirectDeviceControls, 'onChangeAc' | 'onChangeLight' | 'onChangeLightStrip'>;
  eeveePoint?: EeveeCompiledPointMeta | null;
  onOpenQuoteItem?: (meta: EeveeCompiledPointMeta) => void;
  onJumpTo2dPoint?: (meta: EeveeCompiledPointMeta) => void;
  /** 兼容外部调用签名保留 */
  onToggleDevice?: () => void;
  onClose: () => void;
}

export const DeviceShowcaseModal: React.FC<DeviceShowcaseModalProps> = ({
  snapshot,
  eeveePoint = null,
  onOpenQuoteItem,
  onJumpTo2dPoint,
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
    minTop: number;
  } | null>(null);

  // 挂载单一持久化 3D 全息特写画布；仅在关闭窗口卸载时彻底释放 GPU 资源与 WebGL 上下文
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;
    const shell = host.closest('.app-shell');
    const ctrl = new DeviceShowcaseStageController(host, {
      holoPalette: resolveShowcaseHoloPalette(shell?.className ?? ''),
    });
    controllerRef.current = ctrl;
    const win = window as unknown as Record<string, unknown>;
    win.__TWIN3D_SHOWCASE__ = {
      getStats: () => ctrl.getStats(),
      replayFx: () => ctrl.replayFx(),
    };
    // 日夜主题在特写打开期间切换时，同步全息基座配色与浮空文字字影
    const syncPalette = () => {
      const next = resolveShowcaseHoloPalette(shell?.className ?? '');
      ctrl.setHoloPalette(next);
      cardRef.current?.setAttribute('data-holo-palette', next);
    };
    syncPalette();
    const observer = shell ? new MutationObserver(syncPalette) : null;
    if (shell) observer?.observe(shell, { attributes: true, attributeFilter: ['class'] });
    return () => {
      observer?.disconnect();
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
          rect.width || 300,
          rect.height || 420,
          window.innerWidth,
          window.innerHeight,
          10,
          readShowcaseTopInset(cardRef.current)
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
      minTop: readShowcaseTopInset(card),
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
      window.innerHeight,
      10,
      session.minTop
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

  const { productEntry } = snapshot;

  return (
    <aside
      ref={cardRef}
      className={`dsm-card dsm-hologram${dragPos ? ' is-dragged' : ''}`}
      role="dialog"
      aria-modal="false"
      aria-label={`${snapshot.roomNameZh} ${snapshot.titleZh} 3D 特写`}
      aria-describedby="showcase-description"
      data-slot="device-showcase-modal"
      data-surface="hologram"
      data-device-key={snapshot.key}
      data-device-asset={snapshot.assetId}
      data-device-active={snapshot.active ? 'true' : 'false'}
      style={dragPos ? { left: dragPos.x, top: dragPos.y } : undefined}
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
        <section className="dsm-title-block">
          <h3 className="dsm-title" data-role="showcase-title" title={snapshot.titleZh}>
            {snapshot.titleZh}
          </h3>
          <p className="dsm-meta-row">
            <small data-role="showcase-room">{snapshot.roomNameZh}</small>
            {eeveePoint?.deviceLabel && !snapshot.titleZh.includes(eeveePoint.deviceLabel) && (
              <small>{eeveePoint.deviceLabel}</small>
            )}
            <small data-role="showcase-status">{snapshot.statusBadgeZh}</small>
          </p>
        </section>
        <button
          type="button"
          className="dsm-close-btn"
          data-action="showcase-close"
          onClick={onClose}
          aria-label="关闭设备特写窗口"
          title="关闭 (Esc)"
        >
          <X size={16} strokeWidth={1.4} />
        </button>
      </header>

      <section className="dsm-stage-wrap" data-role="showcase-stage" aria-label="拖拽旋转，滚轮缩放">
        <section ref={canvasHostRef} className="dsm-canvas-host" />
        <small className="dsm-stage-hint" aria-hidden="true">360° · 拖拽旋转</small>
      </section>

      <footer className="dsm-footer" data-role="showcase-product-footer">
        {eeveePoint ? (
          <section className="dsm-eevee-meta" data-slot="showcase-eevee-meta" data-product-mode="eevee">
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
                <div className="dsm-eevee-spec-row">
                  {eeveePoint.brandName && (
                    <span className="dsm-eevee-brand" data-role="showcase-brand">
                      {eeveePoint.brandName}
                    </span>
                  )}
                  {eeveePoint.productModel ? (
                    <span
                      className="dsm-eevee-model"
                      data-role="showcase-model"
                      title={eeveePoint.productModel}
                    >
                      {eeveePoint.productModel}
                    </span>
                  ) : eeveePoint.pointCode ? (
                    <span className="dsm-eevee-model" data-role="showcase-model">
                      {eeveePoint.pointCode}
                    </span>
                  ) : (
                    !eeveePoint.brandName && (
                      <span className="dsm-eevee-model" data-role="showcase-model">
                        {eeveePoint.categoryName ?? eeveePoint.deviceLabel}
                      </span>
                    )
                  )}
                </div>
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
              <div className="dsm-eevee-links" data-role="showcase-eevee-links">
                {onOpenQuoteItem && (
                  <button
                    type="button"
                    className="dsm-eevee-link"
                    data-action="showcase-open-quote"
                    onClick={() => onOpenQuoteItem(eeveePoint)}
                  >
                    <ExternalLink size={12} strokeWidth={1.4} />
                    <span>在报价单中定位</span>
                  </button>
                )}
                {onJumpTo2dPoint && (
                  <button
                    type="button"
                    className="dsm-eevee-link is-secondary"
                    data-action="showcase-jump-2d-point"
                    onClick={() => onJumpTo2dPoint(eeveePoint)}
                  >
                    <Crosshair size={12} strokeWidth={1.4} />
                    <span>跳转 2D 点位</span>
                  </button>
                )}
              </div>
            )}
          </section>
        ) : (
          <section className="dsm-product-meta" data-slot="showcase-product-item" data-product-mode="demo">
            <div className="dsm-product-spec-row">
              <span className="dsm-product-category" data-role="showcase-product-category">
                {productEntry.categoryZh}
              </span>
              <span
                className="dsm-product-spec"
                data-role="showcase-product-spec"
                title={productEntry.specSummaryZh}
              >
                {productEntry.specSummaryZh}
              </span>
            </div>
            {productEntry.specs.length > 0 && (
              <div className="dsm-product-specs" data-role="showcase-product-specs">
                {productEntry.specs.map((chip) => (
                  <span key={`${chip.label}-${chip.value}`} className="dsm-product-pill">
                    <span>{chip.label}</span>
                    <strong>{chip.value}</strong>
                  </span>
                ))}
              </div>
            )}
          </section>
        )}
        <p hidden id="showcase-description" data-role="showcase-desc">
          {snapshot.descriptionZh}
        </p>
      </footer>
    </aside>
  );
};

/**
 * `<eevee-3d-card>` Shadow DOM 独立内联样式：
 * Apple 极简毛玻璃美学，不依赖外部 CSS 文件，在 Home Assistant Lovelace 卡片与全屏 Sidebar Panel 中零样式泄露。
 */
export const EEVEE_3D_CARD_SHADOW_CSS = `
:host {
  display: block;
  width: 100%;
  box-sizing: border-box;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "HarmonyOS Sans SC", "Helvetica Neue", sans-serif;
  -webkit-font-smoothing: antialiased;
}
*, *::before, *::after { box-sizing: border-box; }

.eevee-ha-root {
  position: relative;
  width: 100%;
  height: var(--eevee-card-height, 560px);
  min-height: 320px;
  overflow: hidden;
  container-type: inline-size;
  border-radius: var(--ha-card-border-radius, 18px);
  background: #0d1016;
  color: #f4f6fb;
  border: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.24);
  user-select: none;
}
.eevee-ha-root.is-day {
  background: #eceae4;
  color: #16181d;
  border-color: rgba(20, 22, 27, 0.1);
}
.eevee-ha-root.is-panel {
  height: 100%;
  border-radius: 0;
  border: none;
  box-shadow: none;
}

.eevee-ha-viewport {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.eevee-ha-viewport .viewport-wrap {
  position: relative;
  width: 100%;
  height: 100%;
}
.eevee-ha-viewport .viewport-canvas-host,
.eevee-ha-viewport .viewport-overlay-svg,
.eevee-ha-viewport .viewport-labels-layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.eevee-ha-viewport .viewport-overlay-svg,
.eevee-ha-viewport .viewport-labels-layer {
  pointer-events: none;
}
.eevee-ha-viewport .viewport-hover-tip {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 40;
  pointer-events: none;
  padding: 6px 10px;
  border-radius: 10px;
  background: rgba(15, 18, 25, 0.88);
  color: #f8fafc;
  border: 1px solid rgba(255, 255, 255, 0.14);
  backdrop-filter: blur(12px);
  font-size: 11.5px;
  line-height: 1.35;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  transition: opacity 120ms ease;
}
.eevee-ha-viewport .viewport-hover-tip .tip-title { font-weight: 600; }
.eevee-ha-viewport .viewport-hover-tip .tip-hint { opacity: 0.75; font-size: 10.5px; margin-top: 2px; }

.eevee-ha-topbar {
  position: absolute;
  top: 12px;
  left: 12px;
  right: 12px;
  z-index: 15;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  pointer-events: none;
}
.eevee-ha-glass {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  padding: 6px 11px;
  border-radius: 999px;
  background: rgba(15, 18, 26, 0.74);
  color: #f4f6fb;
  border: 1px solid rgba(255, 255, 255, 0.14);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.24);
}
.is-day .eevee-ha-glass {
  background: rgba(255, 255, 255, 0.84);
  color: #16181d;
  border-color: rgba(20, 22, 27, 0.1);
  box-shadow: 0 6px 20px rgba(15, 23, 42, 0.08);
}

.eevee-ha-title {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: -0.01em;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.eevee-ha-sep {
  width: 1px;
  height: 12px;
  background: currentColor;
  opacity: 0.2;
}
.eevee-ha-meta {
  font-size: 11px;
  opacity: 0.8;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.eevee-ha-gpu-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 500;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.09);
  white-space: nowrap;
}
.is-day .eevee-ha-gpu-pill {
  background: rgba(20, 22, 27, 0.06);
}
.eevee-ha-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
  background: #64748b;
}
.eevee-ha-dot.is-sleep { background: #34d399; }
.eevee-ha-dot.is-active { background: #38bdf8; box-shadow: 0 0 8px rgba(56, 189, 248, 0.7); }
.eevee-ha-dot.is-on { background: #fbbf24; box-shadow: 0 0 8px rgba(251, 191, 36, 0.75); }
.eevee-ha-dot.is-alert { background: #f87171; box-shadow: 0 0 10px rgba(248, 113, 113, 0.85); }

.eevee-ha-actions {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  border-radius: 999px;
  background: rgba(15, 18, 26, 0.74);
  border: 1px solid rgba(255, 255, 255, 0.14);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
}
.is-day .eevee-ha-actions {
  background: rgba(255, 255, 255, 0.84);
  border-color: rgba(20, 22, 27, 0.1);
}
.eevee-ha-btn {
  appearance: none;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 11.5px;
  font-weight: 500;
  padding: 5px 10px;
  border-radius: 999px;
  cursor: pointer;
  transition: background 140ms ease, opacity 140ms ease;
  white-space: nowrap;
}
.eevee-ha-btn:hover { background: rgba(255, 255, 255, 0.12); }
.is-day .eevee-ha-btn:hover { background: rgba(20, 22, 27, 0.08); }
.eevee-ha-btn[aria-pressed="true"] {
  background: #ffffff;
  color: #111318;
}
.is-day .eevee-ha-btn[aria-pressed="true"] {
  background: #14161b;
  color: #ffffff;
}
.eevee-ha-btn:disabled { opacity: 0.45; cursor: default; }

.eevee-ha-bottom {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 12px;
  z-index: 15;
  display: flex;
  align-items: center;
  gap: 8px;
  overflow-x: auto;
  padding-bottom: 2px;
  scrollbar-width: none;
  pointer-events: none;
}
.eevee-ha-bottom::-webkit-scrollbar { display: none; }

.eevee-ha-chip {
  pointer-events: auto;
  appearance: none;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(15, 18, 26, 0.78);
  color: #f4f6fb;
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border-radius: 999px;
  padding: 6px 12px;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  cursor: pointer;
  flex-shrink: 0;
  font-size: 11.5px;
  transition: transform 120ms ease, border-color 140ms ease, background 140ms ease;
}
.is-day .eevee-ha-chip {
  background: rgba(255, 255, 255, 0.88);
  color: #16181d;
  border-color: rgba(20, 22, 27, 0.12);
}
.eevee-ha-chip:hover { transform: translateY(-1px); border-color: rgba(255, 255, 255, 0.34); }
.is-day .eevee-ha-chip:hover { border-color: rgba(20, 22, 27, 0.28); }
.eevee-ha-chip.is-selected {
  border-color: #38bdf8;
  box-shadow: 0 0 0 1px rgba(56, 189, 248, 0.45);
}
.eevee-ha-chip.is-alert {
  border-color: rgba(248, 113, 113, 0.75);
  background: rgba(127, 29, 29, 0.78);
  color: #fef2f2;
}
.eevee-ha-chip-label { font-weight: 600; }
.eevee-ha-chip-state { opacity: 0.78; font-size: 11px; font-variant-numeric: tabular-nums; }

.eevee-ha-popover {
  position: absolute;
  top: 58px;
  right: 12px;
  z-index: 20;
  width: 268px;
  border-radius: 16px;
  padding: 14px;
  background: rgba(15, 18, 26, 0.88);
  color: #f4f6fb;
  border: 1px solid rgba(255, 255, 255, 0.16);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.4);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.is-day .eevee-ha-popover {
  background: rgba(255, 255, 255, 0.94);
  color: #16181d;
  border-color: rgba(20, 22, 27, 0.12);
  box-shadow: 0 16px 40px rgba(15, 23, 42, 0.14);
}
.eevee-ha-pop-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.eevee-ha-pop-title { font-size: 13.5px; font-weight: 600; line-height: 1.3; }
.eevee-ha-pop-sub { font-size: 11px; opacity: 0.68; margin-top: 2px; font-family: ui-monospace, SFMono-Regular, monospace; }
.eevee-ha-pop-close {
  appearance: none;
  border: none;
  background: rgba(255, 255, 255, 0.08);
  color: inherit;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  cursor: pointer;
  font-size: 14px;
  line-height: 1;
}
.is-day .eevee-ha-pop-close { background: rgba(20, 22, 27, 0.06); }
.eevee-ha-pop-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
}
.eevee-ha-pop-primary {
  appearance: none;
  border: none;
  width: 100%;
  padding: 8px 12px;
  border-radius: 10px;
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  background: #2563eb;
  color: #ffffff;
  transition: opacity 120ms ease;
}
.eevee-ha-pop-primary:hover { opacity: 0.92; }
.eevee-ha-pop-primary.is-secondary {
  background: rgba(255, 255, 255, 0.12);
  color: inherit;
}
.is-day .eevee-ha-pop-primary.is-secondary { background: rgba(20, 22, 27, 0.08); }
.eevee-ha-slider {
  width: 100%;
  accent-color: #38bdf8;
  cursor: pointer;
}
.eevee-ha-seg {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
}
.eevee-ha-seg button {
  appearance: none;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.06);
  color: inherit;
  border-radius: 8px;
  padding: 5px 4px;
  font-size: 11px;
  cursor: pointer;
}
.is-day .eevee-ha-seg button {
  border-color: rgba(20, 22, 27, 0.12);
  background: rgba(20, 22, 27, 0.04);
}
.eevee-ha-seg button.is-active {
  background: #2563eb;
  color: #ffffff;
  border-color: #2563eb;
}
.eevee-ha-toast {
  position: absolute;
  bottom: 58px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 25;
  padding: 6px 14px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
  background: rgba(15, 18, 26, 0.9);
  color: #f8fafc;
  border: 1px solid rgba(255, 255, 255, 0.16);
  backdrop-filter: blur(12px);
  pointer-events: none;
}
.eevee-ha-banner {
  position: absolute;
  top: 58px;
  left: 12px;
  z-index: 16;
  padding: 6px 12px;
  border-radius: 10px;
  font-size: 11.5px;
  background: rgba(120, 53, 15, 0.85);
  color: #fef3c7;
  border: 1px solid rgba(251, 191, 36, 0.4);
  backdrop-filter: blur(12px);
}
@container (max-width: 560px) {
  .eevee-ha-topbar {
    top: 10px;
    left: 10px;
    right: 10px;
    gap: 6px;
  }
  .eevee-ha-glass {
    padding: 5px 9px;
    gap: 6px;
  }
  .eevee-ha-title {
    max-width: 128px;
    font-size: 12px;
  }
  .eevee-ha-sep,
  .eevee-ha-meta {
    display: none;
  }
  .eevee-ha-btn {
    padding: 4px 8px;
    font-size: 11px;
  }
  .eevee-ha-popover {
    top: auto;
    bottom: 58px;
    right: 10px;
    left: 10px;
    width: auto;
    max-width: calc(100% - 20px);
  }
  .eevee-ha-bottom {
    left: 10px;
    right: 10px;
    bottom: 10px;
    gap: 6px;
  }
  .eevee-ha-chip {
    padding: 5px 10px;
    font-size: 11px;
  }
}
`;

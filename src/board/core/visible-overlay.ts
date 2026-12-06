const DEFAULT_OVERLAY_SELECTOR = '[role="dialog"],[role="menu"]'

function supportsPopoverOpenSelector(): boolean {
  try {
    return (
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('selector(:popover-open)')
    )
  } catch {
    return false
  }
}

function hasVisibleBoxAndStyles(element: Element): boolean {
  const rect = element.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return false

  const win = element.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null)
  if (!win || typeof win.getComputedStyle !== 'function') return true

  for (let cur: Element | null = element; cur; cur = cur.parentElement) {
    const style = win.getComputedStyle(cur)
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse' ||
      (Number.parseFloat(style.opacity) === 0 && style.pointerEvents === 'none')
    ) {
      return false
    }
  }
  return true
}

/**
 * 判断单个浮层元素（dialog / menu 等）当前是否处于用户可见状态。
 * 排除未打开的 `<dialog>`、未处于 `:popover-open` 的 `[popover]`、
 * `[hidden]` / `[inert]` / `[aria-hidden="true"]`、不可见样式及零尺寸包围盒。
 */
export function isOverlayElementVisible(element: Element | null): boolean {
  if (!element || !element.isConnected) return false
  if (element.closest('[hidden], [inert], [aria-hidden="true"]')) return false

  const dialogAncestor = element.closest('dialog')
  if (dialogAncestor && !dialogAncestor.hasAttribute('open')) return false

  const popoverAncestor = element.closest('[popover]')
  if (popoverAncestor && supportsPopoverOpenSelector()) {
    try {
      if (!popoverAncestor.matches(':popover-open')) return false
    } catch {
      // ignore selector support mismatch in synthetic DOM implementations
    }
  }

  return hasVisibleBoxAndStyles(element)
}

/**
 * 检查当前文档内是否存在真正可见的浮层（如打开中的 dialog 或下拉 menu）。
 */
export function hasVisibleOverlay(
  root: ParentNode | null = typeof document !== 'undefined' ? document : null,
  selector = DEFAULT_OVERLAY_SELECTOR,
): boolean {
  if (!root) return false
  const candidates = root.querySelectorAll(selector)
  for (const candidate of candidates) {
    if (isOverlayElementVisible(candidate)) return true
  }
  return false
}

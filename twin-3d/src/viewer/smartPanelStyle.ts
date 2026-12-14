export type SmartPanelEcoStyle = 'mihome' | 'applehome' | 'ha';

export const SMART_PANEL_STYLE_STORAGE_KEY = 'eevee_smart_panel_style';
export const DEFAULT_SMART_PANEL_STYLE: SmartPanelEcoStyle = 'mihome';

export interface SmartPanelStyleOption {
  id: SmartPanelEcoStyle;
  label: string;
  shortLabel: string;
  subtitle: string;
}

export const SMART_PANEL_STYLES: ReadonlyArray<SmartPanelStyleOption> = [
  { id: 'mihome', label: '米家', shortLabel: '米家', subtitle: 'Mi Home' },
  { id: 'applehome', label: 'Apple Home', shortLabel: 'Apple Home', subtitle: '苹果家庭' },
  { id: 'ha', label: 'HA 仪表盘', shortLabel: 'HA 仪表盘', subtitle: 'Home Assistant' },
];

const VALID_STYLES = new Set<string>(['mihome', 'applehome', 'ha']);

/** 将任意外部/持久化输入安全规范化为受支持的三种生态风格之一，非法值降级至默认风格 */
export function parseSmartPanelStyle(
  raw: unknown,
  fallback: SmartPanelEcoStyle = DEFAULT_SMART_PANEL_STYLE
): SmartPanelEcoStyle {
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (VALID_STYLES.has(normalized)) {
      return normalized as SmartPanelEcoStyle;
    }
  }
  return fallback;
}

export function loadSmartPanelStyle(
  fallback: SmartPanelEcoStyle = DEFAULT_SMART_PANEL_STYLE,
  storage?: Pick<Storage, 'getItem'> | null
): SmartPanelEcoStyle {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return fallback;
    return parseSmartPanelStyle(store.getItem(SMART_PANEL_STYLE_STORAGE_KEY), fallback);
  } catch {
    return fallback;
  }
}

export function saveSmartPanelStyle(
  style: SmartPanelEcoStyle,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    store?.setItem(SMART_PANEL_STYLE_STORAGE_KEY, parseSmartPanelStyle(style));
  } catch {
    // 隐私模式或受限沙箱下忽略持久化失败
  }
}

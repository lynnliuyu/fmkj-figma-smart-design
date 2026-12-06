import {
  Bot,
  Box,
  DraftingCompass,
  Contact,
  HousePlug,
  FileUp,
  Palette,
  Presentation,
  ScanSearch,
  Sparkles,
  Wand2,
  Wrench,
  type LucideIcon,
} from 'lucide-react'

import type { PluginId } from '@/plugins/types'

/** 插件图标（能力中心、项目工具箱共用） */
export const PLUGIN_ICONS: Record<PluginId, LucideIcon> = {
  'ai-copilot': Bot,
  'doc-styles': Palette,
  proposal: Presentation,
  'room-insights': Sparkles,
  'smart-select': Wand2,
  'ai-import': ScanSearch,
  'dwg-import': FileUp,
  'after-sales': Wrench,
  'ha-mcp': HousePlug,
  'business-card': Contact,
  'cad-editor': DraftingCompass,
  'twin-3d': Box,
}

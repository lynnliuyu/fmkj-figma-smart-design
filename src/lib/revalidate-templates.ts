import { invalidateTag } from '@/lib/memo-cache'

/** 模板库示例数据（示例母版项目的方案数据）的进程内缓存标签 */
export const TEMPLATE_PREVIEW_TAG = 'template-preview'

/**
 * 方案模板、场景库或它们引用的图片变动后，清除进程内模板示例缓存标签。
 * 原公开营销页 /templates 已废除下线（#362），保留本导出供集合 hook 与工作台模板中心复用。
 */
export function revalidateTemplatePages(_slugs: (string | null | undefined)[] | 'all' = 'all') {
  invalidateTag(TEMPLATE_PREVIEW_TAG)
}

'use client'

import { useCallback, type ReactNode } from 'react'
import {
  ToastViewport,
  useToast,
  type ShowToastFn,
  type ToastOptions,
} from '@astryxdesign/core/Toast'

/**
 * 点位图底部快捷键状态栏高 32px（h-8），工作区外壳底部另有约 9px 留边（底栏上沿距视口底边约 41px）；
 * Astryx ToastViewport 自带 16px（--spacing-4）bottom padding，将 bottom inset 设为 44px
 * → Toast 卡片底边距视口底边 60px，实测距底栏上沿净空约 19px（全屏态约 28px），
 * 彻底避免右下角黑底 Toast 压住「V 选择 H/空格 平移 A 区域 C 标定」状态栏。
 */
export const POINT_MAP_TOAST_BOTTOM_INSET = 44

/**
 * 点位图编辑器内连续操作共用同一 Toast 槽位 ID，默认就地合并替换（overwrite），
 * 避免连续触发时纵向堆叠遮挡画布或关闭后再次弹出过期提示。
 */
export const POINT_MAP_TOAST_SLOT_ID = 'point-map-editor-status'

export function PointMapToastViewport({ children }: { children: ReactNode }) {
  return (
    <ToastViewport
      position="bottomEnd"
      maxVisible={1}
      inset={{ bottom: POINT_MAP_TOAST_BOTTOM_INSET }}
      layerInset={{ blockEnd: POINT_MAP_TOAST_BOTTOM_INSET }}
    >
      {children}
    </ToastViewport>
  )
}

export function usePointMapToast(): ShowToastFn {
  const rawShowToast = useToast()
  return useCallback(
    (options: ToastOptions) =>
      rawShowToast({
        uniqueID: POINT_MAP_TOAST_SLOT_ID,
        collisionBehavior: 'overwrite',
        ...options,
      }),
    [rawShowToast],
  )
}

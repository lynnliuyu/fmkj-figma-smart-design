'use client'

import { useEffect, useRef, useState } from 'react'

import { TextInput } from '@astryxdesign/core/TextInput'

/**
 * 服务端搜索表单里的受控输入框。
 *
 * 结合 Next `<Form>` 的 GET 提交，支持：
 * - 回车即时提交；
 * - 停止输入约 280ms 后自动过滤（无需额外「搜索」按钮）；
 * - 外部 URL 参数变化时同步最新默认值。
 */
export function SearchField({
  name,
  defaultValue = '',
  placeholder,
  ariaLabel,
  controlClassName,
}: {
  /** 表单字段名，随 Form 提交进 query */
  name: string
  /** 初始值：服务端从当前 query 传下来 */
  defaultValue?: string
  placeholder?: string
  /** 可访问名称（官方 label 必填，这里隐藏显示） */
  ariaLabel: string
  /** 官方输入框本体不接 className，一律走 controlClassName */
  controlClassName?: string
}) {
  const [value, setValue] = useState(defaultValue)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const submittedRef = useRef(defaultValue)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    setValue(defaultValue)
    submittedRef.current = defaultValue
  }, [defaultValue])

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  function scheduleSubmit(next: string) {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      if (next === submittedRef.current) return
      submittedRef.current = next
      wrapperRef.current?.closest('form')?.requestSubmit()
    }, 280)
  }

  return (
    <div ref={wrapperRef} className="w-full">
      <TextInput
        label={ariaLabel}
        isLabelHidden
        htmlName={name}
        value={value}
        onChange={(next) => {
          setValue(next)
          scheduleSubmit(next)
        }}
        placeholder={placeholder}
        controlClassName={controlClassName}
      />
    </div>
  )
}

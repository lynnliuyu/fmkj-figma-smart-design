'use client'

import * as React from 'react'

import { Tab, TabList } from '@astryxdesign/core/TabList'

export type SettingsTab = {
  /** 同时也是 URL hash，例如 settings-cost */
  id: string
  label: string
  panel: React.ReactNode
}

/**
 * 设置页分区（#291）。
 *
 * 设置页原来是「外观 + 公司与报价 + 能力开关 + 成本与毛利 + MCP」串成的一条长表单，
 * 滚到成本设置要划过好几屏。这里拆成 Tab，一次只显示一块。
 *
 * 关键约束：**所有面板都保持挂载，只用 `hidden` 隐藏**。
 * 因为「公司与报价 / 文档模板 / 能力开关」在同一个 `<form>` 里提交，
 * 卸载非当前面板会让未提交的字段直接消失——切一次 Tab 再保存就把数据写丢。
 * 隐藏不会丢表单状态，也不会让隐藏面板参与布局。
 *
 * 与 URL hash 双向同步：老链接 `/settings#settings-cost` 直接打开对应分区；
 * 面板自身的 id 由调用方保证（见 page.tsx 的 Section id）。
 */
export function SettingsTabs({ tabs }: { tabs: SettingsTab[] }) {
  // 一个 Tab 里可能挂着多个锚点（例如「能力开关」在「公司与报价」这一个表单里），
  // 老链接指到内层锚点时，选中它所属的 Tab。
  const ids = React.useMemo(() => new Set(tabs.map((t) => t.id)), [tabs])
  const findTab = React.useCallback(
    (id: string) => {
      const target = id === 'settings-capabilities' ? 'settings-brand' : id
      return ids.has(target) ? target : (tabs[0]?.id ?? '')
    },
    [ids, tabs],
  )

  const [active, setActive] = React.useState(() => tabs[0]!.id)

  /**
   * 锚点进来时（例如 `/settings#settings-capabilities`）：
   * 先选中它所属的 Tab，再滚到锚点本身。只选 Tab 不滚动的话，
   * 用户会落在页面顶部、看不到被指的那个开关。
   */
  const focusHash = React.useCallback(() => {
    const id = window.location.hash.replace(/^#/, '')
    if (!id) return
    setActive(findTab(id))
    // 等这一帧把面板的 hidden 去掉再滚动，否则元素还没有布局盒
    window.requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({ block: 'start' })
    })
  }, [findTab])

  React.useEffect(() => {
    focusHash()
    window.addEventListener('hashchange', focusHash)
    return () => window.removeEventListener('hashchange', focusHash)
  }, [focusHash])

  const select = (id: string) => {
    setActive(id)
    // replaceState 不产生额外历史记录：切 Tab 不该把「后退」变成回上一个分区
    window.history.replaceState(null, '', `#${id}`)
  }

  return (
    <div className="flex flex-col gap-4">
      <TabList
        role="tablist"
        value={active}
        onChange={(v: string) => select(v)}
        layout="fill"
        aria-label="设置分区"
        className="sticky top-0 z-10 rounded-[var(--radius-container)] border border-border bg-card p-1"
      >
        {tabs.map((tab) => (
          <Tab key={tab.id} value={tab.id} panelId={tab.id} label={tab.label} />
        ))}
      </TabList>
      {/* 每个面板都保留自己的 id：老链接 `/settings#settings-cost`、
          e2e 里的锚点跳转与 `scrollIntoView` 都靠它定位。 */}
      {tabs.map((tab) => (
        <div
          key={tab.id}
          id={tab.id}
          role="tabpanel"
          hidden={tab.id !== active}
          className="scroll-mt-24"
        >
          {tab.panel}
        </div>
      ))}
    </div>
  )
}

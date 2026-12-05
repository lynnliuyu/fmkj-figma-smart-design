import { Skeleton } from '@astryxdesign/core/Skeleton'

/**
 * 点位图专用 loading（#291）。
 *
 * 画板要等图纸、点位、产品与标定数据全部就绪才渲染，这段时间以前显示的是
 * 工作台通用骨架（三段列表），和「马上出现的画布」完全不像，切换时会闪一下。
 * 这里的骨架保持工具条 + 画布 + 侧栏三段结构，加载完成后布局不跳。
 */
export default function PointMapLoading() {
  return (
    <div data-point-map-loading className="flex min-h-[70vh] flex-col">
      <p role="status" className="sr-only">
        正在加载点位图…
      </p>
      {/* 工具条：与真实顶栏同高，避免加载完成后整页下移 */}
      <div
        aria-hidden="true"
        className="flex min-h-12 items-center gap-2 border-b border-border px-2.5 py-1"
      >
        <Skeleton width="7rem" height="2rem" />
        <Skeleton width="2rem" height="2rem" index={1} />
        <Skeleton width="2rem" height="2rem" index={2} />
        <span className="flex-1" />
        <Skeleton width="5rem" height="2rem" index={0} />
      </div>
      <div aria-hidden="true" className="flex flex-1 flex-col gap-3 p-3 lg:flex-row">
        <Skeleton className="flex-1" height="100%" />
        <div className="flex w-full shrink-0 flex-col gap-2 lg:w-72">
          <Skeleton height="1.25rem" index={0} />
          <Skeleton height="2rem" index={1} />
          <Skeleton height="100%" index={2} />
        </div>
      </div>
    </div>
  )
}

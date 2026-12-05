import { Skeleton } from '@astryxdesign/core/Skeleton'

/**
 * 名片工作室的骨架屏（#295）。
 *
 * 这里**不能**复用 `(workspace)/loading.tsx` 的通用三条长条：名片页是「左舞台 + 右编辑栏」
 * 的双栏结构，通用骨架跳过去会先看到三条通栏长条再跳成双栏，和 `workspace-enter`
 * 叠成二次闪动。这块骨架按真实版面比例摆，跳过去时几何位置基本不动。
 *
 * 卡片比例 1080×648 直接写成 aspect-ratio，骨架块的圆角和间距与真实组件一致。
 */
export default function BusinessCardLoading() {
  return (
    <section
      data-workspace-loading
      data-card-studio-loading
      className="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-5"
    >
      <p role="status" className="sr-only">
        正在加载名片工作室…
      </p>

      <header className="grid gap-2">
        <Skeleton width="8rem" height="1.5rem" />
        <Skeleton width="min(22rem, 100%)" height="1rem" />
      </header>

      <div className="mt-5 grid w-full min-w-0 grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(21rem,24rem)]">
        {/* 预览舞台 */}
        <div className="overflow-hidden rounded-xl bg-card shadow-2xs ring-1 ring-border">
          <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5">
            <Skeleton width="11rem" height="1.5rem" />
            <Skeleton width="7rem" height="1.5rem" />
          </div>
          <div className="bg-muted/55 px-3 py-4 sm:px-6 sm:py-6">
            <div
              aria-hidden
              className="w-full animate-pulse rounded-sm bg-foreground/10"
              style={{ aspectRatio: '1080 / 648' }}
            />
          </div>
          <div className="flex items-center gap-2 border-t border-border px-3 py-2.5">
            <Skeleton width="6rem" height="1.75rem" />
            <Skeleton width="6rem" height="1.75rem" />
            <Skeleton width="6rem" height="1.75rem" />
          </div>
        </div>

        {/* 编辑栏 */}
        <div className="rounded-xl bg-card shadow-2xs ring-1 ring-border">
          <div className="border-b border-border p-1.5">
            <Skeleton width="100%" height="1.75rem" />
          </div>
          <div className="space-y-3 p-3 sm:p-4">
            <div className="grid grid-cols-2 gap-2">
              {[0, 1, 2, 3].map((index) => (
                <div
                  key={index}
                  aria-hidden
                  className="animate-pulse rounded-md bg-foreground/10"
                  style={{ aspectRatio: '1080 / 648' }}
                />
              ))}
            </div>
            <Skeleton width="100%" height="1rem" />
            <Skeleton width="60%" height="1rem" />
          </div>
        </div>
      </div>
    </section>
  )
}

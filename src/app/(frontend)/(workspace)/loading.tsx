import { Skeleton } from '@astryxdesign/core/Skeleton'

import { WORKBENCH_PAGE_CLASS } from '@/components/page-header'

export default function WorkspaceLoading() {
  return (
    <section data-workspace-loading className={WORKBENCH_PAGE_CLASS}>
      <p role="status" className="sr-only">
        正在加载页面…
      </p>
      <header className="grid gap-2 border-b border-border pb-4">
        <Skeleton width="10rem" height="2rem" />
        <Skeleton width="min(24rem, 100%)" height="1rem" />
      </header>
      <ul aria-hidden="true" className="grid gap-3">
        {[0, 1, 2].map((index) => (
          <li key={index}>
            <Skeleton height="3rem" index={index} />
          </li>
        ))}
      </ul>
    </section>
  )
}

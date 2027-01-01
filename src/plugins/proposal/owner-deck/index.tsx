/**
 * 精装画册方案书装配入口（Issue #894）：
 * - 画廊纯白纸面 + 16 张高定实景图 + 动态 2D 专图，按实有设备出页；
 * - 顺序：
 *   01 封面（右 16:9 完整实景出血 + 下方 4 亮点与目录）→
 *   02 全屋 2D 总图 →
 *   03.. 动态 2D 系统专图（0 点位不出页）→
 *   .. 2×2 大画幅空间实景画报（每页最多 4 间）→
 *   末页 底层保障、预算分布与工长备忘（直通「预算」页 A4 报价单）。
 */
import { Fragment } from 'react'

import { resolveDisplayProfile } from '@/lib/display-profile'
import type { ProjectDocsData } from '@/lib/project-docs'

import { chunk } from '../deck/model'
import type { DeckCtx } from '../deck/parts'
import type { DeckTheme } from '../deck/themes'
import { DeckWidescreenPrintStyle } from './chrome'
import { OWNER_ANCHORS, OWNER_ROOMS_PER_PAGE, ownerSubsystemAnchor } from './label-utils'
import { buildOwnerDeckModel, type OwnerChapterJump } from './model'
import {
  OwnerCoverPage,
  OwnerOverviewPlanPage,
  OwnerRoomDesignPage,
  OwnerSubsystemStoryPage,
  OwnerSubsystemUnmappedPage,
  OwnerSummaryBudgetPage,
} from './pages'

export { DeckWidescreenPrintStyle, OWNER_ROOMS_PER_PAGE }

export type { OwnerChapterJump }

/** 返回与渲染页面锚点完全一致的吸顶章节点跳胶囊清单。 */
export function ownerDeckChapters(d: ProjectDocsData): OwnerChapterJump[] {
  return buildOwnerDeckModel(d).chapters
}

type PageRender = (no: number, total: number) => React.ReactNode

export function ownerDeckPages(d: ProjectDocsData, theme: DeckTheme) {
  const model = buildOwnerDeckModel(d)
  const profile = resolveDisplayProfile(d.project.displayProfile)
  const ctx: DeckCtx = {
    m: model.deck,
    theme,
    markers: 'symbol',
    profile,
  }

  const allProjectPoints = [
    ...model.overviewSheets.flatMap((s) => s.points),
    ...model.subsystems.flatMap((sub) => sub.unmappedPoints),
  ]

  const renders: PageRender[] = []
  const tocEntries: { label: string; detail: string; pageNo: number; anchorId: string }[] = []

  // P01 · 杂志级实景封面
  renders.push((no, total) => <OwnerCoverPage ctx={ctx} model={model} no={no} total={total} />)

  // P02+ · 全屋 2D 设备点位总图（多楼层每层一页）
  model.overviewSheets.forEach((s, idx) => {
    const anchorId = idx === 0 ? OWNER_ANCHORS.overview : `${OWNER_ANCHORS.overview}-${idx + 1}`
    const floorSuffix = model.overviewSheets.length > 1 ? `（${s.floorName}）` : ''
    tocEntries.push({
      label: `全屋 2D 点位总图${floorSuffix}`,
      detail: `${s.points.length} 处`,
      pageNo: renders.length + 1,
      anchorId,
    })
    renders.push((no, total) => (
      <OwnerOverviewPlanPage
        model={model}
        s={s}
        floorCount={model.overviewSheets.length}
        anchorId={anchorId}
        no={no}
        total={total}
      />
    ))
  })

  // 动态 2D 系统专图页（左 2D 图 + 右上实景素材 + 右下大白话解读；0 点位绝不出页）
  for (const section of model.subsystems) {
    section.sheets.forEach((s, sheetIdx) => {
      const anchorId = ownerSubsystemAnchor(section.key, sheetIdx)
      const floorSuffix = section.sheets.length > 1 ? `（${s.floorName}）` : ''
      const allFloorPoints =
        model.overviewSheets.find((ov) => ov.sheet.id === s.sheet.id)?.points ?? s.points
      tocEntries.push({
        label: `${section.shortTitle} · 2D 专图${floorSuffix}`,
        detail: `${s.points.length} 处`,
        pageNo: renders.length + 1,
        anchorId,
      })
      renders.push((no, total) => (
        <OwnerSubsystemStoryPage
          model={model}
          section={section}
          s={s}
          allFloorPoints={allFloorPoints}
          allProjectPoints={allProjectPoints}
          sheetIdx={sheetIdx}
          anchorId={anchorId}
          no={no}
          total={total}
        />
      ))
    })

    if (section.unmappedPoints.length > 0) {
      const unmappedAnchor = `${ownerSubsystemAnchor(section.key, 0)}-unmapped`
      tocEntries.push({
        label: `${section.shortTitle} · 待定位`,
        detail: `${section.unmappedPoints.length} 处`,
        pageNo: renders.length + 1,
        anchorId: unmappedAnchor,
      })
      renders.push((no, total) => (
        <OwnerSubsystemUnmappedPage
          ctx={ctx}
          model={model}
          section={section}
          anchorId={unmappedAnchor}
          no={no}
          total={total}
        />
      ))
    }
  }

  // 逐空间实景画报页（每页最多 4 间，自动分页）
  const roomPages = chunk(model.roomStories, OWNER_ROOMS_PER_PAGE)
  roomPages.forEach((rooms, idx) => {
    const anchorId = idx === 0 ? OWNER_ANCHORS.rooms : `${OWNER_ANCHORS.rooms}-${idx + 1}`
    const partSuffix = roomPages.length > 1 ? `（${idx + 1}/${roomPages.length}）` : ''
    tocEntries.push({
      label: `空间实景解读${partSuffix}`,
      detail: `${rooms.length} 间`,
      pageNo: renders.length + 1,
      anchorId,
    })
    renders.push((no, total) => (
      <OwnerRoomDesignPage
        model={model}
        rooms={rooms}
        pageIndex={idx}
        pageCount={roomPages.length}
        anchorId={anchorId}
        no={no}
        total={total}
      />
    ))
  })

  // 末页 · 安全避坑 · 预算占比与开工必盯清单
  tocEntries.push({
    label: '安全避坑 · 预算与开工',
    detail: model.topFourChecklist.length > 0 ? `${model.topFourChecklist.length} 项提醒` : '汇总',
    pageNo: renders.length + 1,
    anchorId: OWNER_ANCHORS.summary,
  })
  renders.push((no, total) => (
    <OwnerSummaryBudgetPage ctx={ctx} model={model} no={no} total={total} />
  ))

  model.tocEntries = tocEntries

  return renders.map((render, i, all) => <Fragment key={i}>{render(i + 1, all.length)}</Fragment>)
}

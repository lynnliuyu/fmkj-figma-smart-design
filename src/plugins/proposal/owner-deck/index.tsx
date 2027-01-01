/**
 * 高定画册级纯业主真数据方案书装配入口（Issue #807 / #885）：
 * - 覆盖 `/print/projects/[id]/proposal`、`/projects/[id]/proposal` 与 `/demo/print/proposal`；
 * - 固定逻辑顺序：01 极简封面 → 02 全屋 2D 点位总图（按楼层）→ 实有品类 2D 专图 →
 *   本屋真实智能生活场景（>=2 个场景时动态生成）→ 透明设备预算清单 → 水电预留与安装提醒。
 */
import { Fragment } from 'react'

import { resolveDisplayProfile } from '@/lib/display-profile'
import type { ProjectDocsData } from '@/lib/project-docs'

import { paginateRows } from '../deck/pages/investment'
import type { DeckCtx } from '../deck/parts'
import type { DeckTheme } from '../deck/themes'
import { OWNER_ANCHORS } from './label-utils'
import { buildOwnerDeckModel, type OwnerChapterJump } from './model'
import {
  OwnerBudgetPage,
  OwnerCoverPage,
  OwnerOverviewPlanPage,
  OwnerScenesPage,
  OwnerSubsystemPlanPage,
  OwnerSubsystemUnmappedPage,
  OwnerWiringPage,
  type OwnerBudgetRow,
} from './pages'

export const OWNER_BUDGET_FULL_ROWS = 12
export const OWNER_BUDGET_LAST_ROWS = 9

export type { OwnerChapterJump }

/** 返回与渲染页面锚点完全一致的章节一键直跳胶囊清单（供吸顶操作条使用）。 */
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

  const renders: PageRender[] = []
  const tocEntries: { label: string; detail: string; pageNo: number; anchorId: string }[] = []

  // 01 极简封面（动态回填目录）
  renders.push((no, total) => <OwnerCoverPage ctx={ctx} model={model} no={no} total={total} />)

  // A. 全屋 2D 点位总图（按楼层）
  for (let i = 0; i < model.overviewSheets.length; i++) {
    const s = model.overviewSheets[i]!
    const overviewAnchorId = i === 0 ? OWNER_ANCHORS.overview : `${OWNER_ANCHORS.overview}-${i + 1}`
    const pageNo = renders.length + 1
    tocEntries.push({
      label: model.overviewSheets.length > 1 ? `全屋总图 · ${s.floorName}` : '全屋 2D 点位总图',
      detail: `${s.points.length}点`,
      pageNo,
      anchorId: overviewAnchorId,
    })
    renders.push((no, total) => (
      <OwnerOverviewPlanPage
        ctx={ctx}
        model={model}
        s={s}
        floorCount={model.overviewSheets.length}
        anchorId={overviewAnchorId}
        no={no}
        total={total}
      />
    ))
  }

  // B. 按实有品类动态生成 2D 分品类专图（没有某品类绝不出页！）
  const allPointsBySheetId = new Map(model.overviewSheets.map((os) => [os.sheet.id, os.points]))
  let subsystemAnchorAssigned = false
  for (const section of model.subsystems) {
    let firstForSection = true
    const sectionAnchorId = !subsystemAnchorAssigned
      ? OWNER_ANCHORS.subsystems
      : `owner-page-sub-${section.key}`
    for (let si = 0; si < section.sheets.length; si++) {
      const s = section.sheets[si]!
      const pageAnchorId = firstForSection
        ? sectionAnchorId
        : `owner-page-sub-${section.key}-${s.sheet.id}`
      if (firstForSection) {
        subsystemAnchorAssigned = true
        tocEntries.push({
          label: `${section.shortTitle}专图`,
          detail: `${section.totalPoints}点`,
          pageNo: renders.length + 1,
          anchorId: pageAnchorId,
        })
        firstForSection = false
      }
      const allFloorPoints = allPointsBySheetId.get(s.sheet.id) ?? s.points
      renders.push((no, total) => (
        <OwnerSubsystemPlanPage
          ctx={ctx}
          model={model}
          section={section}
          s={s}
          allFloorPoints={allFloorPoints}
          anchorId={pageAnchorId}
          no={no}
          total={total}
        />
      ))
    }
    if (section.unmappedPoints.length > 0) {
      const unmappedAnchorId = firstForSection
        ? sectionAnchorId
        : `owner-page-sub-${section.key}-unmapped`
      if (firstForSection) {
        subsystemAnchorAssigned = true
        tocEntries.push({
          label: `${section.shortTitle}明细`,
          detail: `${section.totalPoints}点`,
          pageNo: renders.length + 1,
          anchorId: unmappedAnchorId,
        })
      }
      renders.push((no, total) => (
        <OwnerSubsystemUnmappedPage
          ctx={ctx}
          model={model}
          section={section}
          anchorId={unmappedAnchorId}
          no={no}
          total={total}
        />
      ))
    }
  }

  // C. 本屋真实智能生活场景（仅 >=2 个真实场景时动态生成，绝不虚构未配置设备）
  if (model.livingScenes.length >= 2) {
    tocEntries.push({
      label: '智能生活场景',
      detail: `${model.livingScenes.length}个`,
      pageNo: renders.length + 1,
      anchorId: OWNER_ANCHORS.scenes,
    })
    renders.push((no, total) => <OwnerScenesPage ctx={ctx} model={model} no={no} total={total} />)
  }

  // D. 透明设备预算清单
  const budgetRows: OwnerBudgetRow[] = [
    ...model.deck.items.map((item) => ({ kind: 'item' as const, item })),
    ...model.deck.fees.map((fee) => ({ kind: 'fee' as const, fee })),
  ]
  const budgetPages = paginateRows(budgetRows, OWNER_BUDGET_FULL_ROWS, OWNER_BUDGET_LAST_ROWS)
  tocEntries.push({
    label: '透明设备预算清单',
    detail: `${budgetRows.length}项`,
    pageNo: renders.length + 1,
    anchorId: OWNER_ANCHORS.budget,
  })
  budgetPages.forEach((rows, idx) => {
    const part = budgetPages.length > 1 ? `（${idx + 1}/${budgetPages.length}）` : ''
    const isLast = idx === budgetPages.length - 1
    renders.push((no, total) => (
      <OwnerBudgetPage
        ctx={ctx}
        model={model}
        rows={rows}
        part={part}
        isFirstBudget={idx === 0}
        isLast={isLast}
        no={no}
        total={total}
      />
    ))
  })

  // E. 本屋水电预留与安装提醒
  tocEntries.push({
    label: '水电预留与安装提醒',
    detail: `${model.wiringReminders.length}条`,
    pageNo: renders.length + 1,
    anchorId: OWNER_ANCHORS.wiring,
  })
  renders.push((no, total) => <OwnerWiringPage ctx={ctx} model={model} no={no} total={total} />)

  // 回填封面目录
  model.tocEntries = tocEntries

  return renders.map((render, i, all) => <Fragment key={i}>{render(i + 1, all.length)}</Fragment>)
}

/**
 * 纯业主极简真数据方案书装配入口（Issue #807）：
 * - 覆盖 `/print/projects/[id]/proposal`、`/projects/[id]/proposal`（含右卡 `ScaledDeckIframe`）与 `/demo/print/proposal`；
 * - 固定逻辑顺序：01 极简封面 → 02 全屋 2D 点位总图（按楼层）→ 03.. 实有品类 2D 专图（动态增减）→ 透明设备预算清单 → 水电预留与安装提醒。
 */
import { Fragment } from 'react'

import { resolveDisplayProfile } from '@/lib/display-profile'
import type { ProjectDocsData } from '@/lib/project-docs'

import { paginateRows } from '../deck/pages/investment'
import type { DeckCtx } from '../deck/parts'
import type { DeckTheme } from '../deck/themes'
import { buildOwnerDeckModel } from './model'
import {
  OwnerBudgetPage,
  OwnerCoverPage,
  OwnerOverviewPlanPage,
  OwnerSubsystemPlanPage,
  OwnerSubsystemUnmappedPage,
  OwnerWiringPage,
  type OwnerBudgetRow,
} from './pages'

export const OWNER_BUDGET_FULL_ROWS = 12
export const OWNER_BUDGET_LAST_ROWS = 9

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
  const tocEntries: { label: string; detail: string; pageNo: number }[] = []

  // 01 极简封面（动态回填目录）
  renders.push((no, total) => <OwnerCoverPage ctx={ctx} model={model} no={no} total={total} />)

  // A. 全屋 2D 点位总图（按楼层）
  for (const s of model.overviewSheets) {
    const pageNo = renders.length + 1
    tocEntries.push({
      label: model.overviewSheets.length > 1 ? `全屋总图 · ${s.floorName}` : '全屋 2D 点位总图',
      detail: `${s.points.length}点`,
      pageNo,
    })
    renders.push((no, total) => (
      <OwnerOverviewPlanPage
        ctx={ctx}
        s={s}
        floorCount={model.overviewSheets.length}
        no={no}
        total={total}
      />
    ))
  }

  // B. 按实有品类动态生成 2D 分品类专图（没有某品类绝不出页！）
  const allPointsBySheetId = new Map(model.overviewSheets.map((os) => [os.sheet.id, os.points]))
  for (const section of model.subsystems) {
    let firstForSection = true
    for (const s of section.sheets) {
      if (firstForSection) {
        tocEntries.push({
          label: `${section.shortTitle}专图`,
          detail: `${section.totalPoints}点`,
          pageNo: renders.length + 1,
        })
        firstForSection = false
      }
      const allFloorPoints = allPointsBySheetId.get(s.sheet.id) ?? s.points
      renders.push((no, total) => (
        <OwnerSubsystemPlanPage
          ctx={ctx}
          section={section}
          s={s}
          allFloorPoints={allFloorPoints}
          no={no}
          total={total}
        />
      ))
    }
    if (section.unmappedPoints.length > 0) {
      if (firstForSection) {
        tocEntries.push({
          label: `${section.shortTitle}明细`,
          detail: `${section.totalPoints}点`,
          pageNo: renders.length + 1,
        })
      }
      renders.push((no, total) => (
        <OwnerSubsystemUnmappedPage ctx={ctx} section={section} no={no} total={total} />
      ))
    }
  }

  // C. 透明设备预算清单
  const budgetRows: OwnerBudgetRow[] = [
    ...model.deck.items.map((item) => ({ kind: 'item' as const, item })),
    ...model.deck.fees.map((fee) => ({ kind: 'fee' as const, fee })),
  ]
  const budgetPages = paginateRows(budgetRows, OWNER_BUDGET_FULL_ROWS, OWNER_BUDGET_LAST_ROWS)
  tocEntries.push({
    label: '透明设备预算清单',
    detail: `${budgetRows.length}项`,
    pageNo: renders.length + 1,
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
        isLast={isLast}
        no={no}
        total={total}
      />
    ))
  })

  // D. 本屋水电预留与安装提醒
  tocEntries.push({
    label: '水电预留与安装提醒',
    detail: `${model.wiringReminders.length}条`,
    pageNo: renders.length + 1,
  })
  renders.push((no, total) => <OwnerWiringPage ctx={ctx} model={model} no={no} total={total} />)

  // 回填封面目录
  model.tocEntries = tocEntries

  return renders.map((render, i, all) => <Fragment key={i}>{render(i + 1, all.length)}</Fragment>)
}

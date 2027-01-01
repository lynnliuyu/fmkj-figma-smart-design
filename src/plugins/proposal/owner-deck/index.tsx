/**
 * 《未来智能家蓝图》5–6 页精装设计画册装配入口（Issue #890）：
 * - 彻底去除与「点位」页重复的 4 张分品类工程专图与与「预算」页重复的 2 页 SKU 长表；
 * - 固定精装顺序：
 *   01 封面与四大生活获得感 →
 *   02 你家的一天（24 小时真实智能生活故事轴）→
 *   03.. 推开每扇门的巧思（逐间设计解读，每页最多 6 间自动分页）→
 *   04/05 看不见但最值钱的 4 项设计（安全与避坑）→
 *   末页 全屋总览 · 预算花在刀刃上 & 开工最该盯紧的 4 件事（直达 A4 纸面报价单）。
 */
import { Fragment } from 'react'

import { resolveDisplayProfile } from '@/lib/display-profile'
import type { ProjectDocsData } from '@/lib/project-docs'

import { chunk } from '../deck/model'
import type { DeckCtx } from '../deck/parts'
import type { DeckTheme } from '../deck/themes'
import { OWNER_ANCHORS } from './label-utils'
import { buildOwnerDeckModel, type OwnerChapterJump } from './model'
import {
  OwnerCoverPage,
  OwnerDayStoryPage,
  OwnerDesignPrinciplesPage,
  OwnerRoomDesignPage,
  OwnerSummaryBudgetPage,
} from './pages'

export const OWNER_ROOMS_PER_PAGE = 6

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

  const renders: PageRender[] = []
  const tocEntries: { label: string; detail: string; pageNo: number; anchorId: string }[] = []

  // P01 · 封面 & 四大生活获得感
  renders.push((no, total) => <OwnerCoverPage ctx={ctx} model={model} no={no} total={total} />)

  // P02 · 你家的一天（24 小时真实智能生活故事轴）
  if (model.dayMoments.length > 0) {
    tocEntries.push({
      label: '你家的一天 · 24h 生活动线',
      detail: `${model.dayMoments.length} 个瞬间`,
      pageNo: renders.length + 1,
      anchorId: OWNER_ANCHORS.day,
    })
    renders.push((no, total) => <OwnerDayStoryPage model={model} no={no} total={total} />)
  }

  // P03（>6 间自动分页）· 推开每扇门的巧思
  const roomPages = chunk(model.roomStories, OWNER_ROOMS_PER_PAGE)
  roomPages.forEach((rooms, idx) => {
    const anchorId = idx === 0 ? OWNER_ANCHORS.rooms : `${OWNER_ANCHORS.rooms}-${idx + 1}`
    const partSuffix = roomPages.length > 1 ? `（${idx + 1}/${roomPages.length}）` : ''
    tocEntries.push({
      label: `推开每扇门的巧思${partSuffix}`,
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

  // P04/P05 · 看不见但最值钱的 4 项设计（安全与避坑）
  tocEntries.push({
    label: '看不见但最值钱的 4 项设计',
    detail: '避坑保障',
    pageNo: renders.length + 1,
    anchorId: OWNER_ANCHORS.principles,
  })
  renders.push((no, total) => <OwnerDesignPrinciplesPage model={model} no={no} total={total} />)

  // 末页 · 全屋总览 · 预算花在刀刃上 & 开工最该盯紧的 4 件事
  tocEntries.push({
    label: '全屋总览 · 预算占比与开工清单',
    detail: `${model.topFourChecklist.length} 项提醒`,
    pageNo: renders.length + 1,
    anchorId: OWNER_ANCHORS.summary,
  })
  renders.push((no, total) => (
    <OwnerSummaryBudgetPage ctx={ctx} model={model} no={no} total={total} />
  ))

  model.tocEntries = tocEntries

  return renders.map((render, i, all) => <Fragment key={i}>{render(i + 1, all.length)}</Fragment>)
}

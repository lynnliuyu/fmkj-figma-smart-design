import { REFERENCE_RESIDENCE_PLAN_ID } from './stage-data'

export const VILLA_PLAN_ID = 'villa_garage_180'
export const HOME_DEMOS = [
  { id: REFERENCE_RESIDENCE_PLAN_ID, label: '110㎡ 平层' },
  { id: VILLA_PLAN_ID, label: '180㎡ 独栋' },
] as const
export type HomeDemoId = (typeof HOME_DEMOS)[number]['id']

export function resolveHomeDemo(query: { demo?: unknown; plan?: unknown }): HomeDemoId {
  return (query.demo ?? query.plan) === VILLA_PLAN_ID ? VILLA_PLAN_ID : REFERENCE_RESIDENCE_PLAN_ID
}

import type { NeedLead } from '@/payload-types'

/**
 * 提交需求单时该走哪条路（#233）。
 *
 * 同一个 `converted` 需求单会收到两种请求，处理方式必须相反：
 *  - **重试**：首次提交的响应在网络里丢了，客户端还拿着提交前的旧 revision。
 *    此时项目已建好，再报 `DRAFT_CHANGED` 会把业主挡在「已提交」门外 → 幂等返回既有项目。
 *  - **改答案后重提**（#230 支持）：客户端先保存答案拿到**新** revision 再提交。
 *    这是真实的新内容，必须重新算价并更新同一个项目，不能短路。
 *
 * 所以判定必须同时看 revision 是否匹配，不能只看 `status === 'converted'`。
 * 早期实现漏了这个条件，把第二种也短路掉，导致「提交后仍可修改」永久失效。
 */
export type NeedSubmitAction = 'submit' | 'already-submitted' | 'stale'

export function decideNeedSubmit(input: {
  status: NeedLead['status']
  /** 客户端带来的 revision 是否等于当前需求单的 revision */
  revisionMatches: boolean
  /** 需求单关联的项目是否仍然存在 */
  projectExists: boolean
}): NeedSubmitAction {
  const { status, revisionMatches, projectExists } = input
  if (status === 'converted' && !revisionMatches && projectExists) return 'already-submitted'
  // 项目已被删：无论 revision 如何都回落正常提交，用需求单里现有的答案重建项目，
  // 而不是假装成功（那会让业主以为项目还在）。
  if (status === 'converted') return 'submit'
  return revisionMatches ? 'submit' : 'stale'
}

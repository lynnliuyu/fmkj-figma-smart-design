import { describe, expect, it } from 'vitest'

import { decideNeedSubmit } from './need-submit-decision'

/**
 * #233 的核心边界：同一个 `converted` 需求单会收到两种请求，处理方式必须相反。
 *  - 重试（响应丢失）：客户端还拿着提交前的旧 revision → 幂等返回既有项目
 *  - 改答案后重提：客户端先存答案拿到新 revision → 必须真的更新项目
 * 2026-12-01 独立验收发现早期实现把两者都短路了，导致「提交后仍可修改」永久失效。
 */
describe('decideNeedSubmit', () => {
  it('首次提交（draft）：正常创建/更新', () => {
    expect(decideNeedSubmit({ status: 'draft', revisionMatches: true, projectExists: false })).toBe(
      'submit',
    )
    expect(
      decideNeedSubmit({ status: 'draft', revisionMatches: false, projectExists: false }),
    ).toBe('stale')
  })

  it('converted + 旧 revision + 项目在：这是响应丢失后的重试，幂等返回', () => {
    expect(
      decideNeedSubmit({ status: 'converted', revisionMatches: false, projectExists: true }),
    ).toBe('already-submitted')
  })

  it('converted + revision 匹配：业主改完答案再提交，必须真的更新项目', () => {
    expect(
      decideNeedSubmit({ status: 'converted', revisionMatches: true, projectExists: true }),
    ).toBe('submit')
  })

  it('converted 但项目已被删：回落正常提交，重新建项目', () => {
    expect(
      decideNeedSubmit({ status: 'converted', revisionMatches: false, projectExists: false }),
    ).toBe('submit')
    expect(
      decideNeedSubmit({ status: 'converted', revisionMatches: true, projectExists: false }),
    ).toBe('submit')
  })

  it('revision 不匹配且项目在，但需求单还是 draft：是过期草稿，报 DRAFT_CHANGED', () => {
    expect(decideNeedSubmit({ status: 'draft', revisionMatches: false, projectExists: true })).toBe(
      'stale',
    )
  })
})

export const AI_PAGE_ACTION = 'fmkj:ai-page-action'

export type AiPageAction = 'generate-points' | 'open-ai-style' | 'sync-quote'

export type AiPageActionDetail = { action: AiPageAction; projectId: string }

export function dispatchAiPageAction(action: AiPageAction, projectId: string): boolean {
  return !window.dispatchEvent(
    new CustomEvent<AiPageActionDetail>(AI_PAGE_ACTION, {
      detail: { action, projectId },
      cancelable: true,
    }),
  )
}

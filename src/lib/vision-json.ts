/** Tolerant JSON extractor for LLM outputs (markdown fences + trailing commas). */
export function extractJson<T = unknown>(text: string | null | undefined): T | null {
  if (!text) return null
  let s = text.trim()
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s)
  if (fence) s = fence[1].trim()
  const start = s.indexOf('{')
  const end = s.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  const body = s.slice(start, end + 1)
  try {
    return JSON.parse(body) as T
  } catch {
    try {
      return JSON.parse(body.replace(/,\s*([}\]])/g, '$1')) as T
    } catch {
      return null
    }
  }
}

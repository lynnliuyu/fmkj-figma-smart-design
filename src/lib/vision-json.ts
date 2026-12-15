/**
 * Tolerant JSON extractor for LLM outputs:
 * 1. Markdown code fences + trailing commas;
 * 2. Exact balanced root `{...}` extraction (ignores trailing prose containing braces);
 * 3. Safe truncated-tail repair (drops incomplete trailing string/field/token and closes
 *    open `]` / `}` brackets strictly from the stack without fabricating any values).
 */

type ContainerFrame = {
  open: '{' | '['
  openIndex: number
  lastComma: number
  lastColon: number
}

type ScanResult = {
  valid: boolean
  stack: ContainerFrame[]
  inString: boolean
  stringStart: number
  firstRootEnd: number
}

function tryParseJson<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T
  } catch {
    try {
      return JSON.parse(raw.replace(/,\s*([}\]])/g, '$1')) as T
    } catch {
      return null
    }
  }
}

function scanJsonStructure(source: string): ScanResult {
  const stack: ContainerFrame[] = []
  let inString = false
  let escaped = false
  let stringStart = -1
  let firstRootEnd = -1

  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inString = false
        stringStart = -1
      }
      continue
    }

    if (ch === '"') {
      inString = true
      stringStart = i
      continue
    }

    if (ch === '{' || ch === '[') {
      stack.push({ open: ch, openIndex: i, lastComma: -1, lastColon: -1 })
    } else if (ch === '}' || ch === ']') {
      const top = stack[stack.length - 1]
      if (!top || (ch === '}' && top.open !== '{') || (ch === ']' && top.open !== '[')) {
        return { valid: false, stack, inString, stringStart, firstRootEnd }
      }
      stack.pop()
      if (stack.length === 0 && firstRootEnd < 0) {
        firstRootEnd = i
      }
    } else if (ch === ',' && stack.length > 0) {
      stack[stack.length - 1]!.lastComma = i
    } else if (ch === ':' && stack.length > 0) {
      stack[stack.length - 1]!.lastColon = i
    }
  }

  return { valid: true, stack, inString, stringStart, firstRootEnd }
}

function closeOpenBrackets(candidate: string, stack: readonly ContainerFrame[]): string {
  let suffix = ''
  for (let i = stack.length - 1; i >= 0; i--) {
    suffix += stack[i]!.open === '{' ? '}' : ']'
  }
  return candidate + suffix
}

function isNonEmptyPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value as Record<string, unknown>).length > 0
  )
}

function repairTruncatedJson<T>(source: string): T | null {
  const initial = scanJsonStructure(source)
  if (!initial.valid || !initial.stack.length) return null

  let candidate =
    initial.inString && initial.stringStart >= 0 ? source.slice(0, initial.stringStart) : source

  for (let step = 0; step < 64; step++) {
    candidate = candidate.trimEnd()
    while (candidate.endsWith(',')) {
      candidate = candidate.slice(0, -1).trimEnd()
    }
    if (!candidate.startsWith('{')) return null

    const scan = scanJsonStructure(candidate)
    if (!scan.valid || scan.inString) return null

    const top = scan.stack[scan.stack.length - 1]
    if (!top) {
      const parsed = tryParseJson<T>(candidate)
      return isNonEmptyPlainObject(parsed) ? parsed : null
    }

    const parent = scan.stack.length >= 2 ? scan.stack[scan.stack.length - 2] : null
    const endsWithTrailingColon = top.open === '{' && top.lastColon === candidate.length - 1
    const endsWithEmptyArrayStub = parent?.open === '[' && top.openIndex === candidate.length - 1

    if (!endsWithTrailingColon && !endsWithEmptyArrayStub) {
      const parsed = tryParseJson<T>(closeOpenBrackets(candidate, scan.stack))
      if (isNonEmptyPlainObject(parsed)) return parsed
    }

    // 精准剔除最内层容器末尾的单个残缺字段/元素（绝不伪造键值或空元素）
    let cutTo: number
    if (endsWithEmptyArrayStub && parent) {
      cutTo = parent.lastComma >= 0 ? parent.lastComma : parent.openIndex + 1
    } else if (top.lastComma >= 0) {
      cutTo = top.lastComma
    } else if (top.openIndex + 1 < candidate.length) {
      cutTo = top.openIndex + 1
    } else if (parent) {
      cutTo = parent.lastComma >= 0 ? parent.lastComma : parent.openIndex + 1
    } else {
      return null
    }

    if (cutTo >= candidate.length || cutTo <= 0) return null
    candidate = candidate.slice(0, cutTo)
  }

  return null
}

export function extractJson<T = unknown>(text: string | null | undefined): T | null {
  if (!text) return null
  let s = text.trim()
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s)
  if (fence) {
    s = fence[1].trim()
  } else {
    s = s.replace(/^```(?:json)?\s*/i, '').trim()
  }

  const start = s.indexOf('{')
  if (start < 0) return null

  const end = s.lastIndexOf('}')
  if (end > start) {
    const exact = tryParseJson<T>(s.slice(start, end + 1))
    if (exact !== null) return exact
  }

  const fromRoot = s.slice(start)
  const scanned = scanJsonStructure(fromRoot)
  if (scanned.valid && scanned.firstRootEnd > 0) {
    const balanced = tryParseJson<T>(fromRoot.slice(0, scanned.firstRootEnd + 1))
    if (balanced !== null) return balanced
  }

  return repairTruncatedJson<T>(fromRoot)
}

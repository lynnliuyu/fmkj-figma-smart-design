export function isMcpSameOrigin(request: { url?: string; headers: Headers }) {
  const origin = request.headers.get('origin')
  const base = process.env.PUBLIC_URL || process.env.FIGMA_PUBLIC_URL || request.url
  return Boolean(base && origin === new URL(base).origin)
}

import { AsyncLocalStorage } from 'node:async_hooks'

/**
 * Route Handler 专用作用域：标记由响应头原生 `headers.append('Set-Cookie', ...)` 下发全部 Cookie，
 * 避免写入 `cookies().set()` 触发 Next.js `appendMutableCookies` 按 Cookie 名称单键覆盖多条同名 `Set-Cookie`。
 */
const directResponseCookiesStorage = new AsyncLocalStorage<{ active: boolean }>()

export function withDirectResponseCookies<T>(fn: () => Promise<T>): Promise<T> {
  return directResponseCookiesStorage.run({ active: true }, fn)
}

export function isDirectResponseCookiesActive(): boolean {
  return Boolean(directResponseCookiesStorage.getStore()?.active)
}

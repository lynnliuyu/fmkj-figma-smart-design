import { describe, expect, it } from 'vitest'

import nextConfig from '../next.config'

/**
 * 校验 next.config.ts 中 twin-3d / asset-lab 短链接重定向规则（Issue #489）。
 *
 * 重点确认：
 * 1. /twin-3d → /twin-3d/index.html（临时跳转 permanent: false，Next.js 自动保留全部 query）
 * 2. /asset-lab → /twin-3d/index.html?mode=asset-lab（临时跳转 permanent: false，保留附加 query）
 * 3. 规则仅精确匹配短路径，绝不拦截 /twin-3d/index.html 或 /twin-3d/assets/**（防止死循环）
 */
describe('next.config.ts redirects（#489 twin-3d 与 asset-lab 短链）', () => {
  it('注册 /twin-3d 与 /asset-lab 临时跳转至 /twin-3d/index.html', async () => {
    expect(typeof nextConfig.redirects).toBe('function')
    const rules = await nextConfig.redirects!()

    expect(rules).toContainEqual({
      source: '/twin-3d',
      destination: '/twin-3d/index.html',
      permanent: false,
    })

    expect(rules).toContainEqual({
      source: '/asset-lab',
      destination: '/twin-3d/index.html?mode=asset-lab',
      permanent: false,
    })
  })

  it('任何重定向规则都不拦截 /twin-3d/index.html 与 /twin-3d/assets/** 静态资源直出（无死循环）', async () => {
    const rules = await nextConfig.redirects!()
    const protectedPaths = [
      '/twin-3d/index.html',
      '/twin-3d/assets/index-test.js',
      '/twin-3d/draco/draco_decoder.wasm',
      '/twin-3d/models/test.glb',
    ]

    for (const rule of rules) {
      const pattern = rule.source.replace(/\/:[^/]+\*$/, '(?:/.*)?').replace(/\/:[^/]+/g, '/[^/]+')
      const matcher = new RegExp(`^${pattern}$`)
      for (const staticPath of protectedPaths) {
        expect(matcher.test(staticPath), `${rule.source} 不得命中 ${staticPath}`).toBe(false)
      }
    }
  })

  it('保留既有重定向规则不受影响', async () => {
    const rules = await nextConfig.redirects!()

    expect(rules).toContainEqual({
      source: '/plugins',
      destination: '/capabilities',
      permanent: true,
    })
    expect(rules).toContainEqual({
      source: '/plugins/:path*',
      destination: '/capabilities/:path*',
      permanent: true,
    })
    expect(rules).toContainEqual({
      source: '/knx',
      destination: '/smart-home',
      permanent: true,
    })
    expect(rules).toContainEqual({
      source: '/quotes',
      destination: '/projects?context=quotes',
      permanent: true,
    })
  })
})

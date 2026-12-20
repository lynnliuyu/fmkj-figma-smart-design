import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'

const MP_ROOT = path.resolve(process.cwd(), 'miniprogram')

function walkFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkFiles(full, acc)
    else acc.push(full)
  }
  return acc
}

function collectRegisteredRoutes(): Set<string> {
  const appJson = JSON.parse(fs.readFileSync(path.join(MP_ROOT, 'app.json'), 'utf8')) as {
    pages: string[]
    subpackages?: Array<{ root: string; pages: string[] }>
  }
  const routes = new Set<string>(appJson.pages)
  for (const sp of appJson.subpackages ?? []) {
    for (const p of sp.pages) {
      routes.add(`${sp.root}/${p}`)
    }
  }
  return routes
}

describe('miniprogram 静态体检 (#791)', () => {
  it('app.json 所有页面、分包、tabBar 与全局组件文件完整存在', () => {
    const appJson = JSON.parse(fs.readFileSync(path.join(MP_ROOT, 'app.json'), 'utf8')) as {
      pages: string[]
      subpackages?: Array<{ root: string; pages: string[] }>
      tabBar?: { list?: Array<{ pagePath: string }> }
      usingComponents?: Record<string, string>
    }
    const routes = collectRegisteredRoutes()
    for (const route of routes) {
      for (const ext of ['.js', '.json', '.wxml']) {
        expect(fs.existsSync(path.join(MP_ROOT, `${route}${ext}`)), `Missing ${route}${ext}`).toBe(
          true,
        )
      }
    }
    for (const tab of appJson.tabBar?.list ?? []) {
      expect(routes.has(tab.pagePath), `tabBar route not registered: ${tab.pagePath}`).toBe(true)
    }
    for (const compPath of Object.values(appJson.usingComponents ?? {})) {
      const clean = compPath.replace(/^\//, '')
      expect(
        fs.existsSync(path.join(MP_ROOT, `${clean}.js`)),
        `Missing component ${clean}.js`,
      ).toBe(true)
      expect(
        fs.existsSync(path.join(MP_ROOT, `${clean}.wxml`)),
        `Missing component ${clean}.wxml`,
      ).toBe(true)
    }
  })

  it('所有 JSON 合法、JS 语法无误、WXML 标签成对闭合', () => {
    const files = walkFiles(MP_ROOT)
    for (const file of files) {
      const rel = path.relative(MP_ROOT, file)
      if (file.endsWith('.json')) {
        expect(
          () => JSON.parse(fs.readFileSync(file, 'utf8')),
          `Invalid JSON: ${rel}`,
        ).not.toThrow()
      }
      if (file.endsWith('.js')) {
        const code = fs.readFileSync(file, 'utf8')
        expect(
          () => new vm.Script(code, { filename: rel }),
          `JS syntax error: ${rel}`,
        ).not.toThrow()
      }
      if (file.endsWith('.wxml')) {
        const wxml = fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '')
        const opens: string[] = []
        const tagRe = /<\/?([a-zA-Z][\w-]*)(?:\s+(?:"[^"]*"|'[^']*'|[^'">])*)?>/g
        let match: RegExpExecArray | null
        while ((match = tagRe.exec(wxml))) {
          const full = match[0]
          const tag = match[1]
          const selfClose = /\/>$/.test(full)
          if (full.startsWith('</')) {
            const top = opens.pop()
            expect(top, `Unmatched closing </${tag}> in ${rel}`).toBe(tag)
          } else if (!selfClose) {
            opens.push(tag)
          }
        }
        expect(opens, `Unclosed tags in ${rel}: ${opens.join(', ')}`).toEqual([])
      }
    }
  })

  it('所有静态页面跳转路径均在 app.json 注册，且核心业主页无 B2B 拦路死语或假 SKU', () => {
    const routes = collectRegisteredRoutes()
    const files = walkFiles(MP_ROOT).filter((f) => f.endsWith('.js'))
    const navRe =
      /wx\.(?:navigateTo|redirectTo|reLaunch|switchTab)\(\s*\{\s*url:\s*['"]\/(pages\/[^'"?]+)/g
    for (const file of files) {
      const rel = path.relative(MP_ROOT, file)
      const src = fs.readFileSync(file, 'utf8')
      let m: RegExpExecArray | null
      while ((m = navRe.exec(src))) {
        expect(routes.has(m[1]), `Unregistered route /${m[1]} referenced in ${rel}`).toBe(true)
      }
    }

    const ownerWxmls = [
      'pages/plans/index.wxml',
      'pages/planner/index.wxml',
      'pages/install-order/index.wxml',
      'pages/install-orders/index.wxml',
      'pages/identity/index.wxml',
      'pages/login/index.wxml',
      'pages/mine/index.wxml',
      'pages/advisor/index.wxml',
      'pages/projects/index.wxml',
    ]
    for (const rel of ownerWxmls) {
      const text = fs.readFileSync(path.join(MP_ROOT, rel), 'utf8')
      expect(text, `B2B gatekeeper string in ${rel}`).not.toMatch(
        /我是集成商|员工账号|绑定成员账号|公海|REF-/,
      )
    }

    const codeOnlyPlanner = fs
      .readFileSync(path.join(MP_ROOT, 'utils/planner-options.js'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '')
    expect(codeOnlyPlanner).not.toMatch(/REF-|FALLBACK_CATALOG/)
  })
})

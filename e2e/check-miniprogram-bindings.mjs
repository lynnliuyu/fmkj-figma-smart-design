import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'

const root = fileURLToPath(new URL('../miniprogram/', import.meta.url))
const files = readdirSync(root, { recursive: true }).filter((file) => typeof file === 'string')
const read = (file) => readFileSync(resolve(root, file), 'utf8')
const icons = new Set()
const assertIcon = (path) => {
  assert.match(path, /^\/assets\/icons\/[\w-]+\.svg$/)
  assert.ok(existsSync(root + path), path)
  icons.add(path)
}

const wx = { getStorageSync: () => 'owner' }
function load(file, registers = {}) {
  const module = { exports: {} }
  runInNewContext(
    read(file),
    {
      ...registers,
      module,
      exports: module.exports,
      require: (id) => load(resolve(dirname(file), id + '.js')),
      wx,
      getApp: () => ({ globalData: {} }),
      getCurrentPages: () => [{ route: 'pages/mine/index' }],
    },
    { filename: file },
  )
  return module.exports
}

let bindings = 0
let templates = 0
for (const file of files.filter((path) => path.endsWith('.wxml'))) {
  let handlers
  load(resolve(root, file.replace(/\.wxml$/, '.js')), {
    Page: (definition) => {
      handlers = definition
    },
    Component: (definition) => {
      handlers = definition.methods
    },
  })
  assert.ok(handlers, file)
  const template = read(file).replace(/<!--[\s\S]*?-->/g, '')
  templates++
  for (const [, handler] of template.matchAll(/\b(?:capture-)?(?:bind|catch):?[\w-]+="([^"]+)"/g)) {
    assert.equal(typeof handlers[handler], 'function', `${file} → ${handler}`)
    bindings++
  }
  for (const [path] of template.matchAll(/\/assets\/icons\/[\w-]+\.svg/g)) assertIcon(path)
  // WXSS/WXML can choose an icon name in an expression before appending the extension.
  for (const [, choices] of template.matchAll(/\/assets\/icons\/\{\{([^}]+)\}\}\.svg/g)) {
    const names = [...choices.matchAll(/'([\w-]+)'/g)].map((match) => match[1])
    assert.ok(names.length, `${file} → ${choices}`)
    for (const name of names) assertIcon(`/assets/icons/${name}.svg`)
  }
}

for (const identity of ['owner', 'vendor']) {
  wx.getStorageSync = () => identity
  for (const file of ['custom-tab-bar/index.js', 'components/owner-tabbar/index.js']) {
    load(resolve(root, file), {
      Component: ({ methods }) =>
        methods.render.call({
          setData: ({ list }) =>
            list.forEach(({ iconPath, selectedIconPath }) => {
              assertIcon(iconPath)
              assertIcon(selectedIconPath)
            }),
        }),
    })
  }
}
console.log(
  `PASS ${templates} WXML 模板，${bindings}/${bindings} 事件绑定存在，${icons.size} 个引用的 SVG 全部存在`,
)

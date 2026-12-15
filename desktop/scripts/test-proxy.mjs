// 桌面端国内主站代理绕过策略测试（#681）
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const {
  buildDomesticProxyBypassRules,
  configureDomesticDirectProxy,
  hasExplicitProxyCliOverride,
  resolveStringToProxyRules,
} = require('../src/proxy.js')

// 1. 绕过规则包含 fmkj.top / *.fmkj.top / 本地地址以及自定义自托管域名
const defaultRules = buildDomesticProxyBypassRules('https://fmkj.top')
assert.ok(defaultRules.split(';').includes('fmkj.top'))
assert.ok(defaultRules.split(';').includes('*.fmkj.top'))
assert.ok(defaultRules.split(';').includes('localhost'))
assert.ok(defaultRules.split(';').includes('127.0.0.1'))
assert.ok(defaultRules.split(';').includes('<local>'))

const privateRules = buildDomesticProxyBypassRules('https://eevee.company.cn:8443/projects')
assert.equal(privateRules.split(';')[0], 'eevee.company.cn')
assert.ok(privateRules.split(';').includes('fmkj.top'))
assert.ok(privateRules.split(';').includes('*.fmkj.top'))

// 2. 尊重用户显式代理 CLI 参数或环境变量
assert.equal(hasExplicitProxyCliOverride(['electron', '.'], {}), false)
assert.equal(hasExplicitProxyCliOverride(['electron', '.', '--no-proxy-server'], {}), true)
assert.equal(hasExplicitProxyCliOverride(['electron', '.', '--proxy-server=http://127.0.0.1:8080'], {}), true)
assert.equal(hasExplicitProxyCliOverride(['electron', '.', '--proxy-bypass-list=example.com'], {}), true)
assert.equal(hasExplicitProxyCliOverride(['electron', '.'], { FMKJ_DISABLE_DIRECT_BYPASS: '1' }), true)

// 3. PAC 解析串准确转换为 fixed_servers proxyRules 并附带 direct:// 兜底
assert.equal(resolveStringToProxyRules('DIRECT'), null)
assert.equal(resolveStringToProxyRules(''), null)
assert.equal(
  resolveStringToProxyRules('PROXY 127.0.0.1:1075'),
  'http://127.0.0.1:1075,direct://',
)
assert.equal(
  resolveStringToProxyRules('PROXY 127.0.0.1:7890; SOCKS5 127.0.0.1:7891; DIRECT'),
  'http://127.0.0.1:7890,socks5://127.0.0.1:7891,direct://',
)
assert.equal(
  resolveStringToProxyRules('HTTPS proxy.example.com:443'),
  'https://proxy.example.com:443,direct://',
)

// 4. 命中本机全局代理（如 127.0.0.1:1075）时自动配置 fmkj.top / *.fmkj.top 绕过直连，同时保留代理供海外资源使用
const setProxyCalls = []
const proxySession = {
  resolveProxy: async (url) => {
    assert.equal(url, 'https://fmkj.top')
    return 'PROXY 127.0.0.1:1075'
  },
  setProxy: async (cfg) => {
    setProxyCalls.push(cfg)
  },
}
const applied = await configureDomesticDirectProxy(proxySession, {
  serverUrl: 'https://fmkj.top',
  argv: ['electron', '.'],
  env: {},
})
assert.equal(applied.applied, true)
assert.equal(setProxyCalls.length, 1)
assert.deepEqual(setProxyCalls[0], {
  mode: 'fixed_servers',
  proxyRules: 'http://127.0.0.1:1075,direct://',
  proxyBypassRules: defaultRules,
})

// 5. 本机已直连时不覆盖 session 代理模式
const directCalls = []
const directSession = {
  resolveProxy: async () => 'DIRECT',
  setProxy: async (cfg) => directCalls.push(cfg),
}
const skipped = await configureDomesticDirectProxy(directSession, {
  serverUrl: 'https://fmkj.top',
  argv: ['electron', '.'],
  env: {},
})
assert.equal(skipped.applied, false)
assert.equal(skipped.reason, 'already-direct')
assert.equal(directCalls.length, 0)

// 6. 用户显式传 --proxy-server 时绝不覆盖
const overrideCalls = []
const overridden = await configureDomesticDirectProxy(
  {
    resolveProxy: async () => 'PROXY 127.0.0.1:1075',
    setProxy: async (cfg) => overrideCalls.push(cfg),
  },
  {
    serverUrl: 'https://fmkj.top',
    argv: ['electron', '.', '--proxy-server=http://127.0.0.1:8888'],
    env: {},
  },
)
assert.equal(overridden.applied, false)
assert.equal(overridden.reason, 'explicit-override')
assert.equal(overrideCalls.length, 0)

console.log('✓ proxy: domestic direct bypass rules & system proxy preservation passed')

// 原生导出与批量目录保存安全单测（#528 D6）：覆盖文件名清洗、路径穿越拦截、重名去重与真实落盘。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const {
  decodeFilePayload,
  ensurePdfFileName,
  isSameTrustedPrintDocument,
  resolveSafeChildPath,
  sanitizeFileName,
  writeBatchToDirectory,
  writeFileSafely,
} = require('../src/export-files.js')
const { isSameOrigin } = require('../src/lib/urls.js')

test('sanitizeFileName：剥离路径穿越、分隔符、非法字符与 Windows 保留设备名', () => {
  assert.equal(sanitizeFileName('../../etc/passwd'), 'etc_passwd')
  assert.equal(sanitizeFileName('..\\..\\Windows\\system32\\evil.exe'), 'Windows_system32_evil.exe')
  assert.equal(sanitizeFileName('报价单:客厅/主卧*?.pdf'), '报价单_客厅_主卧__.pdf')
  assert.equal(sanitizeFileName('   ...   ', 'fallback'), 'fallback')
  assert.equal(sanitizeFileName('CON.pdf'), '_CON.pdf')
  assert.equal(sanitizeFileName('nul'), '_nul')
  assert.equal(sanitizeFileName('a\0b\nc.jpg'), 'abc.jpg')
  assert.equal(ensurePdfFileName('客厅点位图'), '客厅点位图.pdf')
  assert.equal(ensurePdfFileName('客厅点位图.PDF'), '客厅点位图.PDF')
})

test('resolveSafeChildPath：目标路径始终锁定在选定目录内并自动去重', () => {
  const baseDir = path.resolve('/tmp/eevee-export-test')
  const used = new Set()

  const first = resolveSafeChildPath(baseDir, '../secret/plan.jpg', 'export', used)
  assert.equal(path.dirname(first.targetPath), baseDir)
  assert.ok(!first.fileName.includes('..'))
  assert.ok(!first.fileName.includes('/'))
  assert.ok(!first.fileName.includes('\\'))

  const dup = resolveSafeChildPath(baseDir, '../secret/plan.jpg', 'export', used)
  assert.equal(path.dirname(dup.targetPath), baseDir)
  assert.notEqual(dup.fileName, first.fileName)
  assert.match(dup.fileName, /-2\.jpg$/)
})

test('decodeFilePayload：支持 dataUrl、base64 与 Uint8Array', () => {
  const fromDataUrl = decodeFilePayload({
    dataUrl: `data:text/plain;base64,${Buffer.from('hello').toString('base64')}`,
  })
  assert.equal(fromDataUrl.toString('utf8'), 'hello')

  const fromBase64 = decodeFilePayload({ base64: Buffer.from('world').toString('base64') })
  assert.equal(fromBase64.toString('utf8'), 'world')

  const fromBytes = decodeFilePayload({ bytes: new Uint8Array([1, 2, 3]) })
  assert.deepEqual([...fromBytes], [1, 2, 3])

  assert.throws(() => decodeFilePayload({}), /INVALID_FILE_PAYLOAD/)
})

test('writeBatchToDirectory：批量写入单目录，路径穿越文件名被安全清洗在目录内', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eevee-batch-'))
  try {
    const result = writeBatchToDirectory(dir, [
      { name: '../../escape.jpg', dataUrl: `data:image/jpeg;base64,${Buffer.from('img1').toString('base64')}` },
      { name: '平面图-01.jpg', bytes: new Uint8Array([65, 66]) },
      { name: '平面图-01.jpg', bytes: new Uint8Array([67, 68]) },
    ])
    assert.equal(result.ok, true)
    assert.equal(result.count, 3)
    assert.equal(result.files.length, 3)
    const realDir = fs.realpathSync(dir)
    for (const filePath of result.paths) {
      assert.equal(path.dirname(filePath), realDir)
      assert.ok(fs.existsSync(filePath))
    }
    assert.equal(fs.readFileSync(result.paths[0], 'utf8'), 'img1')
    assert.equal(fs.readFileSync(result.paths[1], 'utf8'), 'AB')
    assert.equal(fs.readFileSync(result.paths[2], 'utf8'), 'CD')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('writeBatchToDirectory：拒绝符号链接目录与目标符号链接，且绝不静默覆盖既有文件', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eevee-symlink-'))
  try {
    const outDir = path.join(root, 'export')
    const outsideDir = path.join(root, 'outside')
    fs.mkdirSync(outDir)
    fs.mkdirSync(outsideDir)
    const outsideSecret = path.join(outsideDir, 'secret.txt')
    fs.writeFileSync(outsideSecret, 'ORIGINAL-SECRET')

    // 1) 目录本身是符号链接 → 拒绝
    const linkedDir = path.join(root, 'linked-export')
    fs.symlinkSync(outsideDir, linkedDir)
    assert.throws(
      () => writeBatchToDirectory(linkedDir, [{ name: 'plan.jpg', bytes: new Uint8Array([1, 2]) }]),
      /SYMLINK_NOT_ALLOWED/,
    )

    // 2) 目录内同名目标是符号链接 → 拒绝且外部文件未被修改
    const evilLink = path.join(outDir, 'evil.jpg')
    fs.symlinkSync(outsideSecret, evilLink)
    assert.throws(
      () => writeBatchToDirectory(outDir, [{ name: 'evil.jpg', bytes: Buffer.from('OVERWRITTEN') }]),
      /SYMLINK_NOT_ALLOWED/,
    )
    assert.equal(fs.readFileSync(outsideSecret, 'utf8'), 'ORIGINAL-SECRET')

    // 3) 目录内已有普通同名文件 → 独占创建自动分配后缀，不静默覆写原文件
    const existingFile = path.join(outDir, 'plan.jpg')
    fs.writeFileSync(existingFile, 'EXISTING-CONTENT')
    const res = writeBatchToDirectory(outDir, [{ name: 'plan.jpg', bytes: Buffer.from('NEW-EXPORT') }])
    assert.equal(res.ok, true)
    assert.equal(fs.readFileSync(existingFile, 'utf8'), 'EXISTING-CONTENT', '既有文件不得被静默覆盖')
    assert.equal(res.files[0], 'plan-2.jpg')
    assert.equal(fs.readFileSync(res.paths[0], 'utf8'), 'NEW-EXPORT')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('writeFileSafely：PDF 原子提交拒绝符号链接父目录与符号链接目标，正常替换普通文件', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eevee-pdf-safe-'))
  try {
    const outDir = path.join(root, 'out')
    const outsideDir = path.join(root, 'outside')
    fs.mkdirSync(outDir)
    fs.mkdirSync(outsideDir)
    const outsideFile = path.join(outsideDir, 'target.pdf')
    fs.writeFileSync(outsideFile, 'DO-NOT-TOUCH')

    // 目标为符号链接 → 拒绝且外部文件不受影响
    const linkedTarget = path.join(outDir, 'quote.pdf')
    fs.symlinkSync(outsideFile, linkedTarget)
    assert.throws(() => writeFileSafely(linkedTarget, Buffer.from('%PDF-1.4 evil')), /SYMLINK_NOT_ALLOWED/)
    assert.equal(fs.readFileSync(outsideFile, 'utf8'), 'DO-NOT-TOUCH')

    // 父目录为符号链接 → 拒绝
    const linkedParent = path.join(root, 'linked-out')
    fs.symlinkSync(outsideDir, linkedParent)
    assert.throws(
      () => writeFileSafely(path.join(linkedParent, 'new.pdf'), Buffer.from('%PDF-1.4 new')),
      /SYMLINK_NOT_ALLOWED/,
    )

    // 正常目标路径与用户确认替换已有普通文件 → 原子写入成功且无残留 tmp
    const okPdf = path.join(outDir, 'ok.pdf')
    writeFileSafely(okPdf, Buffer.from('%PDF-1.4 v1'))
    assert.equal(fs.readFileSync(okPdf, 'utf8'), '%PDF-1.4 v1')
    writeFileSafely(okPdf, Buffer.from('%PDF-1.4 v2'))
    assert.equal(fs.readFileSync(okPdf, 'utf8'), '%PDF-1.4 v2')
    const leftovers = fs.readdirSync(outDir).filter((name) => name.endsWith('.tmp'))
    assert.deepEqual(leftovers, [])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('isSameTrustedPrintDocument：阻断保存框期间页面跳转、跨域或换帧 TOCTOU 竞态', () => {
  const ctx = { serverOrigin: 'https://fmkj.top', isSameOrigin }
  const expected = { url: 'https://fmkj.top/print/quotes/42', routingId: 7, processId: 11 }
  const makeSender = (overrides = {}) => ({
    isDestroyed: () => false,
    isLoadingMainFrame: () => false,
    getURL: () => 'https://fmkj.top/print/quotes/42',
    mainFrame: { url: 'https://fmkj.top/print/quotes/42', routingId: 7, processId: 11 },
    ...overrides,
  })

  assert.equal(isSameTrustedPrintDocument(makeSender(), expected, ctx), true)
  // 页面跳转到另一个路由
  assert.equal(
    isSameTrustedPrintDocument(
      makeSender({ mainFrame: { url: 'https://fmkj.top/projects', routingId: 7, processId: 11 } }),
      expected,
      ctx,
    ),
    false,
  )
  // 跨帧替换（routingId / processId 变化）
  assert.equal(
    isSameTrustedPrintDocument(
      makeSender({ mainFrame: { url: 'https://fmkj.top/print/quotes/42', routingId: 8, processId: 11 } }),
      expected,
      ctx,
    ),
    false,
  )
  // 主帧正在跳转加载中
  assert.equal(isSameTrustedPrintDocument(makeSender({ isLoadingMainFrame: () => true }), expected, ctx), false)
  // 窗口已销毁
  assert.equal(isSameTrustedPrintDocument(makeSender({ isDestroyed: () => true }), expected, ctx), false)
})

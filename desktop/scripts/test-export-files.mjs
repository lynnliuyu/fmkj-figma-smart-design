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
  resolveSafeChildPath,
  sanitizeFileName,
  writeBatchToDirectory,
} = require('../src/export-files.js')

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
    for (const filePath of result.paths) {
      assert.equal(path.dirname(filePath), path.resolve(dir))
      assert.ok(fs.existsSync(filePath))
    }
    assert.equal(fs.readFileSync(result.paths[0], 'utf8'), 'img1')
    assert.equal(fs.readFileSync(result.paths[1], 'utf8'), 'AB')
    assert.equal(fs.readFileSync(result.paths[2], 'utf8'), 'CD')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

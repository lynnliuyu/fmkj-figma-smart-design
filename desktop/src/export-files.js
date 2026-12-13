'use strict'

// 桌面端原生导出文件工具（纯 Node，无 Electron 依赖，单测可直接跑）：
// - 严格清洗文件名，阻断路径穿越（../、/、\、空字节、控制字符、Windows 保留设备名）；
// - 批量导出写入用户选定目录前二次校验目标路径严格位于选定目录内。

const fs = require('node:fs')
const path = require('node:path')

const MAX_BATCH_FILES = 200
const MAX_SINGLE_FILE_BYTES = 50 * 1024 * 1024
const MAX_FILENAME_LENGTH = 120
const WINDOWS_RESERVED_NAMES = new Set([
  'con',
  'prn',
  'aux',
  'nul',
  'com1',
  'com2',
  'com3',
  'com4',
  'com5',
  'com6',
  'com7',
  'com8',
  'com9',
  'lpt1',
  'lpt2',
  'lpt3',
  'lpt4',
  'lpt5',
  'lpt6',
  'lpt7',
  'lpt8',
  'lpt9',
])

/**
 * 严格清洗单个文件名，仅允许安全单层文件名，彻底杜绝路径穿越与非法字符。
 */
function sanitizeFileName(rawName, fallback = 'export') {
  const safeFallback = String(fallback || 'export').replace(/[/\\<>:"|?*\x00-\x1f\x7f]/g, '_') || 'export'
  if (typeof rawName !== 'string') return safeFallback

  // 先剥离控制字符、空字节和开头的 ../ / ..\ 穿越前缀，再清洗所有路径分隔符与保留字符
  let cleaned = rawName
    .replace(/\0/g, '')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/(?:^|[/\\])\.\.(?=[/\\]|$)/g, '')
    .replace(/[/\\]+/g, '_')
    .replace(/[<>:"|?*]/g, '_')
    .replace(/\.\.+/g, '.')
    .trim()
    .replace(/^[._\s]+|[.\s]+$/g, '')

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    cleaned = safeFallback
  }

  // 拆分扩展名并限长，避免 Windows MAX_PATH 或异常超长文件名
  const extMatch = /\.([a-z0-9]{1,10})$/i.exec(cleaned)
  let ext = extMatch ? extMatch[0] : ''
  let stem = ext ? cleaned.slice(0, -ext.length) : cleaned
  stem = stem.replace(/[.\s]+$/g, '')
  if (!stem) stem = safeFallback

  if (WINDOWS_RESERVED_NAMES.has(stem.toLowerCase())) {
    stem = `_${stem}`
  }

  const maxStemLen = Math.max(1, MAX_FILENAME_LENGTH - ext.length)
  if (stem.length > maxStemLen) {
    stem = stem.slice(0, maxStemLen).replace(/[.\s]+$/g, '') || safeFallback
  }

  return `${stem}${ext}`
}

/** 规范化 PDF 导出文件名，确保带 .pdf 扩展名。 */
function ensurePdfFileName(rawName, fallback = 'export') {
  const base = sanitizeFileName(rawName, fallback)
  return /\.pdf$/i.test(base) ? base : `${base}.pdf`
}

/**
 * 解析并校验单层子文件路径：保证最终路径的父目录与 baseDir 严格一致，无路径穿越。
 */
function resolveSafeChildPath(baseDir, rawName, fallback = 'export', usedNames = null) {
  const resolvedBase = path.resolve(String(baseDir || ''))
  let candidate = sanitizeFileName(rawName, fallback)

  if (usedNames instanceof Set) {
    const extMatch = /\.([a-z0-9]{1,10})$/i.exec(candidate)
    const ext = extMatch ? extMatch[0] : ''
    const stem = ext ? candidate.slice(0, -ext.length) : candidate
    let suffix = 2
    while (usedNames.has(candidate.toLowerCase())) {
      candidate = `${stem}-${suffix}${ext}`
      suffix += 1
    }
    usedNames.add(candidate.toLowerCase())
  }

  const target = path.resolve(resolvedBase, candidate)
  const rel = path.relative(resolvedBase, target)
  if (
    !rel ||
    rel === '.' ||
    rel === '..' ||
    rel.startsWith(`..${path.sep}`) ||
    path.isAbsolute(rel) ||
    path.dirname(target) !== resolvedBase
  ) {
    throw new Error('PATH_TRAVERSAL_BLOCKED')
  }
  return { fileName: candidate, targetPath: target }
}

/** 解码前端传来的文件负载（dataUrl / base64 / Uint8Array / Buffer）。 */
function decodeFilePayload(item) {
  if (!item || typeof item !== 'object') throw new Error('INVALID_FILE_ITEM')

  let buffer = null
  if (typeof item.dataUrl === 'string' && item.dataUrl.startsWith('data:')) {
    const commaIndex = item.dataUrl.indexOf(',')
    if (commaIndex === -1) throw new Error('INVALID_DATA_URL')
    const meta = item.dataUrl.slice(5, commaIndex)
    const payload = item.dataUrl.slice(commaIndex + 1)
    buffer = /;base64$/i.test(meta) ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'utf8')
  } else if (typeof item.base64 === 'string') {
    buffer = Buffer.from(item.base64, 'base64')
  } else if (Buffer.isBuffer(item.bytes)) {
    buffer = item.bytes
  } else if (item.bytes instanceof Uint8Array) {
    buffer = Buffer.from(item.bytes.buffer, item.bytes.byteOffset, item.bytes.byteLength)
  } else if (ArrayBuffer.isView(item.bytes)) {
    buffer = Buffer.from(item.bytes.buffer, item.bytes.byteOffset, item.bytes.byteLength)
  } else if (item.bytes instanceof ArrayBuffer) {
    buffer = Buffer.from(item.bytes)
  }

  if (!buffer) throw new Error('INVALID_FILE_PAYLOAD')
  if (buffer.length > MAX_SINGLE_FILE_BYTES) throw new Error('FILE_TOO_LARGE')
  return buffer
}

/** 将一批文件安全写入指定目录，每个文件名均经严格清洗与越界校验。 */
function writeBatchToDirectory(baseDir, files) {
  if (typeof baseDir !== 'string' || !baseDir.trim()) throw new Error('DIRECTORY_REQUIRED')
  if (!Array.isArray(files) || files.length === 0) throw new Error('FILES_REQUIRED')
  if (files.length > MAX_BATCH_FILES) throw new Error('TOO_MANY_FILES')

  const resolvedBase = path.resolve(baseDir)
  const stat = fs.statSync(resolvedBase)
  if (!stat.isDirectory()) throw new Error('NOT_A_DIRECTORY')

  const usedNames = new Set()
  const savedFiles = []
  const savedPaths = []

  for (let i = 0; i < files.length; i += 1) {
    const item = files[i]
    const fallback = `export-${String(i + 1).padStart(2, '0')}`
    const buffer = decodeFilePayload(item)
    const { fileName, targetPath } = resolveSafeChildPath(resolvedBase, item.name, fallback, usedNames)
    fs.writeFileSync(targetPath, buffer)
    savedFiles.push(fileName)
    savedPaths.push(targetPath)
  }

  return {
    ok: true,
    directory: resolvedBase,
    count: savedFiles.length,
    files: savedFiles,
    paths: savedPaths,
  }
}

module.exports = {
  MAX_BATCH_FILES,
  MAX_SINGLE_FILE_BYTES,
  decodeFilePayload,
  ensurePdfFileName,
  resolveSafeChildPath,
  sanitizeFileName,
  writeBatchToDirectory,
}

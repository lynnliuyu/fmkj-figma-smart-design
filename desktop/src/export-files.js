'use strict'

// 桌面端原生导出文件工具（纯 Node，无 Electron 依赖，单测可直接跑）：
// - 严格清洗文件名，阻断路径穿越（../、/、\、空字节、控制字符、Windows 保留设备名）；
// - 批量导出拒绝符号链接/重解析点、校验父目录 realpath 同界，使用 O_CREAT|O_EXCL|O_NOFOLLOW
//   独占创建（同名时自动分配不冲突后缀，绝不跟随已有符号链接、绝不静默覆盖既有文件）；
// - 单文件安全提交（PDF）校验父目录与目标均非符号链接，独占写临时文件并 fsync 后原子 rename。

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const MAX_BATCH_FILES = 200
const MAX_SINGLE_FILE_BYTES = 50 * 1024 * 1024
const MAX_FILENAME_LENGTH = 120
const MAX_COLLISION_ATTEMPTS = 500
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

const EXCLUSIVE_WRITE_FLAGS =
  fs.constants.O_CREAT |
  fs.constants.O_EXCL |
  fs.constants.O_WRONLY |
  (typeof fs.constants.O_NOFOLLOW === 'number' ? fs.constants.O_NOFOLLOW : 0)

function splitStemAndExt(fileName) {
  const extMatch = /\.([a-z0-9]{1,10})$/i.exec(fileName)
  const ext = extMatch ? extMatch[0] : ''
  const stem = ext ? fileName.slice(0, -ext.length) : fileName
  return { stem, ext }
}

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

  let { stem, ext } = splitStemAndExt(cleaned)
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

/** 校验目录本身存在、不是符号链接/重解析点，且解析后的真实路径稳定一致。 */
function assertSafeDirectory(dirPath) {
  const resolved = path.resolve(String(dirPath || ''))
  let lst
  try {
    lst = fs.lstatSync(resolved)
  } catch {
    throw new Error('DIRECTORY_NOT_FOUND')
  }
  if (lst.isSymbolicLink()) throw new Error('SYMLINK_NOT_ALLOWED')
  if (!lst.isDirectory()) throw new Error('NOT_A_DIRECTORY')
  const realDir = fs.realpathSync(resolved)
  const realStat = fs.lstatSync(realDir)
  if (realStat.isSymbolicLink() || !realStat.isDirectory()) {
    throw new Error('SYMLINK_NOT_ALLOWED')
  }
  return realDir
}

/** 校验候选子路径严格落在 realBase 目录单层以内。 */
function assertChildWithinBase(realBase, fileName) {
  const target = path.resolve(realBase, fileName)
  const rel = path.relative(realBase, target)
  if (
    !rel ||
    rel === '.' ||
    rel === '..' ||
    rel.startsWith(`..${path.sep}`) ||
    path.isAbsolute(rel) ||
    path.dirname(target) !== realBase
  ) {
    throw new Error('PATH_TRAVERSAL_BLOCKED')
  }
  return target
}

/**
 * 解析并校验单层子文件路径：保证最终路径的父目录与 baseDir 严格一致，无路径穿越。
 */
function resolveSafeChildPath(baseDir, rawName, fallback = 'export', usedNames = null) {
  const resolvedBase = path.resolve(String(baseDir || ''))
  let candidate = sanitizeFileName(rawName, fallback)

  if (usedNames instanceof Set) {
    const { stem, ext } = splitStemAndExt(candidate)
    let suffix = 2
    while (usedNames.has(candidate.toLowerCase())) {
      candidate = `${stem}-${suffix}${ext}`
      suffix += 1
    }
    usedNames.add(candidate.toLowerCase())
  }

  const target = assertChildWithinBase(resolvedBase, candidate)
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

/** 使用内核级独占创建（O_CREAT|O_EXCL|O_NOFOLLOW）写入新文件，绝不跟随符号链接或覆写同名文件。 */
function writeExclusiveInDirectory(realBase, preferredName, buffer, usedNames) {
  const { stem, ext } = splitStemAndExt(preferredName)

  for (let attempt = 0; attempt < MAX_COLLISION_ATTEMPTS; attempt += 1) {
    const candidate = attempt === 0 ? preferredName : `${stem}-${attempt + 1}${ext}`
    if (usedNames.has(candidate.toLowerCase())) continue

    // 每次写入前复核父目录仍为原真实非链接目录
    if (assertSafeDirectory(realBase) !== realBase) {
      throw new Error('DIRECTORY_CHANGED')
    }
    const targetPath = assertChildWithinBase(realBase, candidate)

    // 先检查目标若已存在：如果是符号链接直接拒绝同名（不跟随）；若是普通文件则跳到下一个不冲突后缀。
    let existing = null
    try {
      existing = fs.lstatSync(targetPath)
    } catch (error) {
      if (!error || error.code !== 'ENOENT') throw error
    }
    if (existing) {
      if (existing.isSymbolicLink() && attempt === 0) {
        throw new Error('SYMLINK_NOT_ALLOWED')
      }
      continue
    }

    let fd
    try {
      fd = fs.openSync(targetPath, EXCLUSIVE_WRITE_FLAGS, 0o600)
    } catch (error) {
      if (error && error.code === 'EEXIST') continue
      if (error && error.code === 'ELOOP') throw new Error('SYMLINK_NOT_ALLOWED')
      throw error
    }

    try {
      const fstat = fs.fstatSync(fd)
      if (!fstat.isFile()) throw new Error('INVALID_TARGET_FILE')
      fs.writeFileSync(fd, buffer)
      fs.fsyncSync(fd)
      usedNames.add(candidate.toLowerCase())
      return { fileName: candidate, targetPath }
    } finally {
      fs.closeSync(fd)
    }
  }

  throw new Error('TOO_MANY_FILENAME_COLLISIONS')
}

/**
 * 将一批文件安全写入指定目录：
 * - 拒绝符号链接目录与目标符号链接；
 * - 全程以 realpath 锁定选定目录边界；
 * - 独占创建新文件，遇到已存在文件自动分配无冲突后缀，绝不静默覆盖既有文件。
 */
function writeBatchToDirectory(baseDir, files) {
  if (typeof baseDir !== 'string' || !baseDir.trim()) throw new Error('DIRECTORY_REQUIRED')
  if (!Array.isArray(files) || files.length === 0) throw new Error('FILES_REQUIRED')
  if (files.length > MAX_BATCH_FILES) throw new Error('TOO_MANY_FILES')

  const realBase = assertSafeDirectory(baseDir)
  const usedNames = new Set()
  const savedFiles = []
  const savedPaths = []

  for (let i = 0; i < files.length; i += 1) {
    const item = files[i]
    const fallback = `export-${String(i + 1).padStart(2, '0')}`
    const buffer = decodeFilePayload(item)
    const sanitized = sanitizeFileName(item.name, fallback)
    const { fileName, targetPath } = writeExclusiveInDirectory(realBase, sanitized, buffer, usedNames)
    savedFiles.push(fileName)
    savedPaths.push(targetPath)
  }

  return {
    ok: true,
    directory: realBase,
    count: savedFiles.length,
    files: savedFiles,
    paths: savedPaths,
  }
}

/**
 * 单文件安全提交（用于系统保存对话框明确确认后的 PDF 落盘）：
 * - 拒绝父目录或目标路径为符号链接/非普通文件；
 * - 在真实父目录内用 O_CREAT|O_EXCL|O_NOFOLLOW 写入临时文件并 fsync；
 * - 复核父目录与目标非符号链接后原子 rename 替换目标目录项（绝不跟随目标符号链接）。
 */
function writeFileSafely(targetFilePath, buffer) {
  if (typeof targetFilePath !== 'string' || !targetFilePath.trim()) throw new Error('TARGET_PATH_REQUIRED')
  if (!Buffer.isBuffer(buffer)) throw new Error('INVALID_BUFFER')
  if (buffer.length > MAX_SINGLE_FILE_BYTES) throw new Error('FILE_TOO_LARGE')

  const resolvedTarget = path.resolve(targetFilePath)
  const parentDir = path.dirname(resolvedTarget)
  const baseName = path.basename(resolvedTarget)
  if (!baseName || baseName === '.' || baseName === '..') throw new Error('INVALID_TARGET_FILE')

  const realParent = assertSafeDirectory(parentDir)
  const canonicalTarget = assertChildWithinBase(realParent, baseName)

  const checkExistingNotSymlink = () => {
    try {
      const lst = fs.lstatSync(canonicalTarget)
      if (lst.isSymbolicLink()) throw new Error('SYMLINK_NOT_ALLOWED')
      if (!lst.isFile()) throw new Error('INVALID_TARGET_FILE')
    } catch (error) {
      if (error && error.code !== 'ENOENT') throw error
    }
  }

  checkExistingNotSymlink()

  const tempName = `.eevee-export-${process.pid}-${crypto.randomBytes(6).toString('hex')}.tmp`
  const tempPath = assertChildWithinBase(realParent, tempName)
  let fd
  try {
    fd = fs.openSync(tempPath, EXCLUSIVE_WRITE_FLAGS, 0o600)
    try {
      fs.writeFileSync(fd, buffer)
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }

    // 提交前再次确认父目录未被掉包且目标仍非符号链接
    if (assertSafeDirectory(parentDir) !== realParent) {
      throw new Error('DIRECTORY_CHANGED')
    }
    checkExistingNotSymlink()
    fs.renameSync(tempPath, canonicalTarget)
    return canonicalTarget
  } catch (error) {
    try {
      fs.unlinkSync(tempPath)
    } catch {
      // ignore cleanup error
    }
    throw error
  }
}

/**
 * 校验发起 PDF 导出的文档是否仍为原受信任同源主文档（防保存对话框期间页面跳转/换帧 TOCTOU 竞态）。
 */
function isSameTrustedPrintDocument(sender, expected, { serverOrigin, isSameOrigin } = {}) {
  if (!sender || typeof sender.isDestroyed !== 'function' || sender.isDestroyed()) return false
  if (typeof sender.isLoadingMainFrame === 'function' && sender.isLoadingMainFrame()) return false
  if (!expected || typeof expected.url !== 'string' || !expected.url) return false
  const mainFrame = sender.mainFrame
  const currentUrl = (mainFrame && mainFrame.url) || (typeof sender.getURL === 'function' ? sender.getURL() : '')
  if (!currentUrl || currentUrl !== expected.url) return false
  if (typeof isSameOrigin === 'function' && !isSameOrigin(currentUrl, serverOrigin)) return false
  if (expected.routingId !== null && expected.routingId !== undefined && mainFrame && mainFrame.routingId !== expected.routingId) {
    return false
  }
  if (expected.processId !== null && expected.processId !== undefined && mainFrame && mainFrame.processId !== expected.processId) {
    return false
  }
  return true
}

module.exports = {
  MAX_BATCH_FILES,
  MAX_SINGLE_FILE_BYTES,
  assertSafeDirectory,
  decodeFilePayload,
  ensurePdfFileName,
  isSameTrustedPrintDocument,
  resolveSafeChildPath,
  sanitizeFileName,
  writeBatchToDirectory,
  writeFileSafely,
}

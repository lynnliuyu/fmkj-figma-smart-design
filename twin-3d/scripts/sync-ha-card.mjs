#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TWIN3D_DIR = path.resolve(__dirname, '..');
const SRC_FILE = path.join(TWIN3D_DIR, 'dist-ha-card', 'eevee-3d-card.js');
const DEST_DIR = path.resolve(TWIN3D_DIR, '..', 'ha-integration', 'custom_components', 'eevee_3d', 'www');
const DEST_FILE = path.join(DEST_DIR, 'eevee-3d-card.js');

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const checkOnly = process.argv.includes('--check');

if (!fs.existsSync(SRC_FILE)) {
  console.error(`❌ 未找到构建产物：${SRC_FILE}（请先运行 pnpm --dir twin-3d run build:ha-card）`);
  process.exit(1);
}

const srcBuf = fs.readFileSync(SRC_FILE);
const srcHash = sha256(srcBuf);

if (checkOnly) {
  if (!fs.existsSync(DEST_FILE)) {
    console.error(`❌ 缺少已同步的 HA 卡片产物：${DEST_FILE}`);
    process.exit(1);
  }
  const destBuf = fs.readFileSync(DEST_FILE);
  const destHash = sha256(destBuf);
  if (srcHash !== destHash) {
    console.error(`❌ HA 卡片产物与 twin-3d 构建不一致：\n  dist: ${srcHash}\n  www : ${destHash}`);
    process.exit(1);
  }
  console.log(`✓ eevee-3d-card.js 校验一致 (${(destBuf.length / 1024).toFixed(1)} KiB, sha256=${destHash.slice(0, 12)})`);
  process.exit(0);
}

fs.mkdirSync(DEST_DIR, { recursive: true });
fs.writeFileSync(DEST_FILE, srcBuf);
console.log(`✓ 已同步 eevee-3d-card.js -> ${DEST_FILE} (${(srcBuf.length / 1024).toFixed(1)} KiB, sha256=${srcHash.slice(0, 12)})`);

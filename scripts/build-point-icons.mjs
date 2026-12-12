/**
 * 点位图标：scripts/point-icons/mapping.json 里选定的原图 → public/point-icons/<设备类型>.png
 * 画板、点位面板、导出文档、图例共用。用法：node scripts/build-point-icons.mjs
 *
 * 原则：不改图形，只在原图基础上优化——
 * 1. 裁透明边、主体居中，四周留白 = 主体长边 × PAD（与画板符号一致）；
 * 2. 灰色图标按类别色上色（深灰线条 → 加深的类别色，浅灰填充 → 类别色浅调），本身有颜色的保持原色；
 * 3. 线条加深、加粗：细线图标（灯带、轨道灯等细长图形）加粗更多，缩到画布尺寸仍看得清；
 * 4. 外圈白色描边，压在户型图线条上也能分开；
 * 5. 输出 256px PNG（public/point-icons/<设备类型>.png），同时生成 point-icons.generated.ts（只含版本与主体比例，
 *    不内嵌图片数据，避免把图片打进前端脚本）。
 * 改了素材或参数后把 VERSION 加一，让浏览器重新加载。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import sharp from 'sharp'

import { SYMBOL_ASSET_PAD } from '../src/board/packs/smart-home/symbols.generated.ts'
import { categoryOfType, DEVICE_TYPES } from '../src/lib/device-types.ts'

const VERSION = 6
const N = 256 // 输出尺寸（含留白）
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(ROOT, 'scripts/point-icons')
const OUT = path.join(ROOT, 'public/point-icons')
const GEN = path.join(ROOT, 'src/board/packs/smart-home/point-icons.generated.ts')
const CUSTOM_TYPES = { 'custom-1793550513224': 'ceiling-ap' }

/**
 * Issue #496 重绘的核心照明点位默认彩色图标（建筑设计院级矢量源 → 256px 抗锯齿 PNG + 白色护边）：
 * - downlight：收细外环、干净精致，密集矩阵排布不压画面；
 * - spotlight：小巧紧凑、清晰出光锥与方向箭头，与筒灯一眼区分；
 * - ceiling-light：高辨识度「双环柔光圆盘」；
 * - pendant-light：高辨识度「中心吊杆点 + 8 向星芒灯臂」俯视轮廓，大户型全览秒锁定主灯；
 * - light-strip：彻底废除「LED ▬」贴纸，重绘为干净建筑风格的线性发光灯槽图标。
 */
function buildPendantArmsSvg() {
  const parts = []
  const cx = 128
  const cy = 128
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4
    const major = i % 2 === 0
    const rArm = major ? 86 : 70
    const rBulb = major ? 13 : 10
    const x2 = +(cx + Math.cos(a) * rArm).toFixed(2)
    const y2 = +(cy + Math.sin(a) * rArm).toFixed(2)
    parts.push(
      `<line x1="${cx}" y1="${cy}" x2="${x2}" y2="${y2}" stroke="${major ? '#78350f' : '#9a3412'}" stroke-width="${major ? 9 : 7}" stroke-linecap="round"/>`,
    )
    parts.push(
      `<circle cx="${x2}" cy="${y2}" r="${rBulb}" fill="${major ? '#fef08a' : '#fde68a'}" stroke="${major ? '#78350f' : '#b45309'}" stroke-width="${major ? 5.5 : 4.5}"/>`,
    )
  }
  return parts.join('')
}

const REDESIGNED_LIGHTING_SVGS = {
  downlight: {
    gw: 1,
    gh: 1,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
      <defs>
        <radialGradient id="dl-fill" cx="50%" cy="46%" r="54%">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="56%" stop-color="#fffbeb"/>
          <stop offset="100%" stop-color="#fde68a"/>
        </radialGradient>
      </defs>
      <circle cx="128" cy="128" r="106" fill="#ffffff"/>
      <circle cx="128" cy="128" r="95" fill="url(#dl-fill)" stroke="#b45309" stroke-width="11"/>
      <circle cx="128" cy="128" r="65" fill="none" stroke="#d97706" stroke-opacity="0.52" stroke-width="4.5"/>
      <circle cx="128" cy="128" r="14" fill="#f59e0b" fill-opacity="0.34"/>
    </svg>`,
  },
  spotlight: {
    gw: 0.92,
    gh: 1,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
      <defs>
        <radialGradient id="sp-lens" cx="50%" cy="44%" r="56%">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="55%" stop-color="#fef3c7"/>
          <stop offset="100%" stop-color="#fbbf24"/>
        </radialGradient>
        <linearGradient id="sp-beam" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.52"/>
          <stop offset="100%" stop-color="#fde68a" stop-opacity="0.08"/>
        </linearGradient>
      </defs>
      <path d="M128 24 A68 68 0 1 1 127.9 24 Z" fill="#ffffff"/>
      <path d="M72 126 L44 218 Q128 242 212 218 L184 126 Z" fill="#ffffff"/>
      <path d="M84 132 L58 212 Q128 232 198 212 L172 132 Z" fill="url(#sp-beam)"/>
      <circle cx="128" cy="88" r="56" fill="url(#sp-lens)" stroke="#9a3412" stroke-width="11"/>
      <circle cx="128" cy="88" r="33" fill="none" stroke="#d97706" stroke-width="4.5" stroke-opacity="0.65"/>
      <circle cx="128" cy="88" r="11" fill="#b45309"/>
      <line x1="88" y1="142" x2="68" y2="196" stroke="#d97706" stroke-width="6.5" stroke-linecap="round" stroke-opacity="0.78"/>
      <line x1="168" y1="142" x2="188" y2="196" stroke="#d97706" stroke-width="6.5" stroke-linecap="round" stroke-opacity="0.78"/>
      <line x1="128" y1="146" x2="128" y2="216" stroke="#92400e" stroke-width="12" stroke-linecap="round"/>
      <path d="M98 186 L128 220 L158 186" fill="none" stroke="#92400e" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
  },
  'ceiling-light': {
    gw: 1,
    gh: 1,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
      <defs>
        <radialGradient id="cl-outer" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="58%" stop-color="#fef3c7"/>
          <stop offset="86%" stop-color="#fcd34d"/>
          <stop offset="100%" stop-color="#f59e0b"/>
        </radialGradient>
        <radialGradient id="cl-inner" cx="50%" cy="46%" r="54%">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="68%" stop-color="#fffbeb"/>
          <stop offset="100%" stop-color="#fde68a"/>
        </radialGradient>
      </defs>
      <circle cx="128" cy="128" r="110" fill="#ffffff"/>
      <circle cx="128" cy="128" r="100" fill="url(#cl-outer)" stroke="#92400e" stroke-width="10"/>
      <circle cx="128" cy="128" r="66" fill="url(#cl-inner)" stroke="#b45309" stroke-width="7.5"/>
      <circle cx="128" cy="128" r="35" fill="none" stroke="#f59e0b" stroke-opacity="0.48" stroke-width="4"/>
      <circle cx="128" cy="128" r="10" fill="#d97706" fill-opacity="0.6"/>
    </svg>`,
  },
  'pendant-light': {
    gw: 1,
    gh: 1,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
      <defs>
        <radialGradient id="pl-aura" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#fef3c7" stop-opacity="0.92"/>
          <stop offset="62%" stop-color="#fde68a" stop-opacity="0.46"/>
          <stop offset="100%" stop-color="#fffbeb" stop-opacity="0.1"/>
        </radialGradient>
      </defs>
      <circle cx="128" cy="128" r="112" fill="#ffffff" fill-opacity="0.96"/>
      <circle cx="128" cy="128" r="100" fill="url(#pl-aura)" stroke="#d97706" stroke-opacity="0.58" stroke-width="4" stroke-dasharray="10 7"/>
      ${buildPendantArmsSvg()}
      <circle cx="128" cy="128" r="26" fill="#fffbeb" stroke="#78350f" stroke-width="7.5"/>
      <circle cx="128" cy="128" r="11" fill="#78350f"/>
    </svg>`,
  },
  'light-strip': {
    gw: 1,
    gh: 0.34,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
      <defs>
        <linearGradient id="ls-wash" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#fbbf24" stop-opacity="0"/>
          <stop offset="32%" stop-color="#fde68a" stop-opacity="0.62"/>
          <stop offset="50%" stop-color="#f59e0b" stop-opacity="0.88"/>
          <stop offset="68%" stop-color="#fde68a" stop-opacity="0.62"/>
          <stop offset="100%" stop-color="#fbbf24" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <rect x="14" y="80" width="228" height="96" rx="18" fill="#ffffff"/>
      <rect x="24" y="88" width="208" height="80" rx="14" fill="url(#ls-wash)"/>
      <rect x="28" y="114" width="200" height="28" rx="6" fill="#f59e0b" stroke="#92400e" stroke-width="5"/>
      <rect x="36" y="123" width="184" height="10" rx="5" fill="#fef9c3"/>
      <path d="M36 96 H24 V160 H36" fill="none" stroke="#78350f" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M220 96 H232 V160 H220" fill="none" stroke="#78350f" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
  },
}

async function buildFromSvg(spec) {
  const rendered = await sharp(Buffer.from(spec.svg), { density: 288 })
    .ensureAlpha()
    .trim({ threshold: 2 })
    .toBuffer({ resolveWithObject: true })
  const { width: tw, height: th } = rendered.info
  const L = Math.max(tw, th)
  const body = Math.round(N / (1 + 2 * SYMBOL_ASSET_PAD))
  const bw = Math.max(1, Math.round((tw / L) * body))
  const bh = Math.max(1, Math.round((th / L) * body))
  const png = await sharp(rendered.data)
    .resize(bw, bh, { kernel: 'lanczos3' })
    .extend({
      top: Math.floor((N - bh) / 2),
      bottom: Math.ceil((N - bh) / 2),
      left: Math.floor((N - bw) / 2),
      right: Math.ceil((N - bw) / 2),
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png({ compressionLevel: 9, quality: 95 })
    .toBuffer()
  return { png, gw: +(tw / L).toFixed(4), gh: +(th / L).toFixed(4) }
}

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)
const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b

async function build(file, type) {
  const color = hex(categoryOfType(type)?.color ?? '#525252')
  const ink = lerp(color, [0, 0, 0], 0.3)
  const tint = lerp(color, [255, 255, 255], 0.78)
  // 1. 裁边 + 居中
  const trimmed = await sharp(file)
    .ensureAlpha()
    .trim({ threshold: 10 })
    .toBuffer({ resolveWithObject: true })
  const { width: tw, height: th } = trimmed.info
  const L = Math.max(tw, th)
  const body = Math.round(N / (1 + 2 * SYMBOL_ASSET_PAD))
  const bw = Math.max(1, Math.round((tw / L) * body))
  const bh = Math.max(1, Math.round((th / L) * body))
  const { data } = await sharp(trimmed.data)
    .resize(bw, bh, { kernel: 'lanczos3' })
    .extend({
      top: Math.floor((N - bh) / 2),
      bottom: Math.ceil((N - bh) / 2),
      left: Math.floor((N - bw) / 2),
      right: Math.ceil((N - bw) / 2),
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .raw()
    .toBuffer({ resolveWithObject: true })
  const px = new Float32Array(data)
  // 有的原图用透明度表示深浅（黑色 + 不同透明度）：先按白底换成看得见的颜色，图形内部变为不透明
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3] / 255
    if (!a) continue
    for (let k = 0; k < 3; k++) px[i + k] = px[i + k] * a + 255 * (1 - a)
    px[i + 3] = a >= 0.12 ? 255 : px[i + 3]
  }
  // 2. 上色：整张图几乎没有彩色像素才算灰色图标
  let colored = 0
  let solid = 0
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue
    solid++
    if (Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2]) > 40)
      colored++
  }
  const gray = colored < solid * 0.05 || categoryOfType(type)?.slug === 'lock'
  // 3. 线条：比图标自身平均亮度明显更暗的像素
  let sum = 0
  for (let i = 0; i < px.length; i += 4)
    if (px[i + 3] >= 128) sum += lum(px[i], px[i + 1], px[i + 2])
  const avg = sum / Math.max(1, solid)
  // 细长图形（短边不到长边 30%，如灯带、轨道灯）整体当作线条，加粗更多
  const thin = Math.min(tw, th) / L < 0.3
  const isLine = new Uint8Array(N * N)
  for (let p = 0; p < N * N; p++) {
    const i = p * 4
    if (px[i + 3] >= 128 && (thin || lum(px[i], px[i + 1], px[i + 2]) < Math.min(avg - 25, 170)))
      isLine[p] = 1
  }
  for (let p = 0; p < N * N; p++) {
    const i = p * 4
    if (px[i + 3] === 0) continue
    let c = [px[i], px[i + 1], px[i + 2]]
    if (thin) c = lerp(c, ink, 0.75) // 细长图形整体就是线条：直接用加深的类别色
    else if (isLine[p]) c = gray ? ink : lerp(c, [0, 0, 0], 0.15) // 线条：灰色图标用类别色，有色图标稍微加深
    else if (gray) c = lerp(ink, tint, Math.min(1, Math.max(0, (lum(...c) - 90) / 130)) ** 0.6)
    px[i] = c[0]
    px[i + 1] = c[1]
    px[i + 2] = c[2]
  }
  const r = thin ? 8 : 2
  const out = new Float32Array(px)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const p = y * N + x
      if (isLine[p]) continue
      let best = -1
      let bd = 1e9
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const xx = x + dx
          const yy = y + dy
          const d = dx * dx + dy * dy
          if (xx < 0 || yy < 0 || xx >= N || yy >= N || d > r * r || d >= bd) continue
          const q = yy * N + xx
          if (isLine[q]) {
            best = q
            bd = d
          }
        }
      if (best < 0) continue
      const i = p * 4
      const j = best * 4
      out[i] = px[j]
      out[i + 1] = px[j + 1]
      out[i + 2] = px[j + 2]
      out[i + 3] = 255
    }
  // 4. 白色外圈：在原图形外面垫一圈白色
  const H = 5
  const alpha = new Uint8Array(N * N)
  for (let p = 0; p < N * N; p++) alpha[p] = out[p * 4 + 3] > 40 ? 1 : 0
  const rgba = Buffer.alloc(N * N * 4)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const p = y * N + x
      const i = p * 4
      const a = out[i + 3] / 255
      let halo = 0
      if (a < 1)
        for (let dy = -H; dy <= H && !halo; dy++)
          for (let dx = -H; dx <= H; dx++) {
            const xx = x + dx
            const yy = y + dy
            if (
              xx >= 0 &&
              yy >= 0 &&
              xx < N &&
              yy < N &&
              dx * dx + dy * dy <= H * H &&
              alpha[yy * N + xx]
            ) {
              halo = 1
              break
            }
          }
      // 前景叠在白色光晕上
      const ba = halo ? 1 : 0
      const oa = a + ba * (1 - a)
      rgba[i] = oa ? Math.round((out[i] * a + 255 * ba * (1 - a)) / oa) : 0
      rgba[i + 1] = oa ? Math.round((out[i + 1] * a + 255 * ba * (1 - a)) / oa) : 0
      rgba[i + 2] = oa ? Math.round((out[i + 2] * a + 255 * ba * (1 - a)) / oa) : 0
      rgba[i + 3] = Math.round(oa * 255)
    }
  const png = await sharp(rgba, { raw: { width: N, height: N, channels: 4 } })
    .png({ compressionLevel: 9, palette: true, quality: 95 })
    .toBuffer()
  return { png, gw: +(tw / L).toFixed(4), gh: +(th / L).toFixed(4) }
}

const mapping = JSON.parse(fs.readFileSync(path.join(SRC, 'mapping.json'), 'utf8'))
const valid = new Set(DEVICE_TYPES.map((t) => t.value))
fs.mkdirSync(OUT, { recursive: true })
for (const f of fs.readdirSync(OUT)) if (/\.(svg|png)$/.test(f)) fs.rmSync(path.join(OUT, f))
const geom = {}
for (const [key, a] of Object.entries(mapping.assignments)) {
  const type = CUSTOM_TYPES[key] ?? key
  if (!valid.has(type) || (mapping.hidden ?? []).includes(type)) continue
  const { png, gw, gh } = REDESIGNED_LIGHTING_SVGS[type]
    ? await buildFromSvg(REDESIGNED_LIGHTING_SVGS[type])
    : await build(path.join(SRC, a.path), type)
  fs.writeFileSync(path.join(OUT, `${type}.png`), png)
  geom[type] = { gw, gh }
  console.log('✓', type)
}
const rows = Object.entries(geom)
  .map(([k, v]) => `  ['${k}', ${v.gw}, ${v.gh}],`)
  .join('\n')
fs.writeFileSync(
  GEN,
  [
    '/** 由 scripts/build-point-icons.mjs 生成，已按紧凑元组表编码（运行时导出对象与原表完全等价）。 */',
    '',
    `export const POINT_ICON_VERSION = ${VERSION}`,
    '',
    'const ICON_ROWS: readonly (readonly [string, number, number])[] = [',
    rows,
    ']',
    '',
    '/** 主体比例（长边 = 1），四周留白与画板符号相同 */',
    'export const POINT_ICON_GEOM: Record<string, { gw: number; gh: number }> = Object.fromEntries(',
    '  ICON_ROWS.map(([k, gw, gh]) => [k, { gw, gh }]),',
    ')',
    '',
  ].join('\n'),
)
console.log(`generated ${Object.keys(geom).length} icons → public/point-icons`)

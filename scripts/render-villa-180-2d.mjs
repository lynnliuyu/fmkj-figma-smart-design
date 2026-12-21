#!/usr/bin/env node
/**
 * 1:1 确定性生成 `180㎡ 双车位人车家独栋别墅` 真实 2D 建筑平面底图：
 *   - 唯一几何数据源：`twin-3d/src/demos/villaGarageResidence.ts`（`VILLA_GARAGE_180_PLAN`）
 *   - 输出：`public/brand/villa-garage-180-2d.png`（1200 × 1500，严格等比映射 15200 × 19700 mm）
 *   - 用法：`node scripts/render-villa-180-2d.mjs`
 */
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import vm from 'node:vm'
import ts from 'typescript'

const ROOT = path.resolve(import.meta.dirname, '..')
const require = createRequire(path.join(ROOT, 'package.json'))
const { chromium } = require('playwright')

// 与 src/lib/demo-project-overview.ts 中 DEMO_180_IMAGE 严格一致
export const VILLA_180_CANVAS = {
  width: 1200,
  height: 1500,
  west: 129,
  east: 1071.4,
  north: 139,
  south: 1360.4,
  maxMmX: 15200,
  maxMmY: 19700,
  pxPerMm: 0.062,
}

function loadTsModule(filePath, cache = new Map()) {
  const abs = path.resolve(filePath)
  if (cache.has(abs)) return cache.get(abs).exports
  const code = fs.readFileSync(abs, 'utf8')
  const { outputText } = ts.transpileModule(code, {
    fileName: abs,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  })
  const mod = { exports: {} }
  cache.set(abs, mod)
  const localRequire = (spec) => {
    if (spec.startsWith('.')) {
      const target = path.resolve(path.dirname(abs), spec)
      const resolved = fs.existsSync(`${target}.ts`) ? `${target}.ts` : target
      return loadTsModule(resolved, cache)
    }
    return require(spec)
  }
  const fn = vm.runInThisContext(`(function(require, module, exports){${outputText}\n})`, {
    filename: abs,
  })
  fn(localRequire, mod, mod.exports)
  return mod.exports
}

const { VILLA_GARAGE_180_PLAN: plan } = loadTsModule(
  path.join(ROOT, 'twin-3d/src/demos/villaGarageResidence.ts'),
)

const S = VILLA_180_CANVAS.pxPerMm
const OX = VILLA_180_CANVAS.west
const OY = VILLA_180_CANVAS.north
const tx = (mmX) => Number((OX + mmX * S).toFixed(2))
const ty = (mmY) => Number((OY + mmY * S).toFixed(2))
const len = (mm) => Number((mm * S).toFixed(2))

const wallById = new Map(plan.walls.map((w) => [w.id, w]))

function wallVec(w) {
  const dx = w.end[0] - w.start[0]
  const dy = w.end[1] - w.start[1]
  const L = Math.hypot(dx, dy) || 1
  return { dx, dy, ux: dx / L, uy: dy / L, nx: -dy / L, ny: dx / L, L }
}

function polyStr(pts) {
  return pts.map(([x, y]) => `${tx(x)},${ty(y)}`).join(' ')
}

function escapeXml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** 1. 房间材质底面（柔和建筑淡彩，区分湿区、双车位环氧车库、户外防腐木露台、玄关门廊） */
function renderRooms() {
  const fillByType = {
    terrace: 'url(#pat-deck)',
    garage: '#E5E8EA',
    porch: '#ECEEEB',
    bathroom: 'url(#pat-wet)',
    laundry: 'url(#pat-wet)',
    utility: '#EAECEB',
    entry: '#F0F1EE',
    hallway: '#F6F6F3',
    living_dining: '#FAF9F6',
    master_bedroom: '#F7F4EE',
    bedroom: '#F7F5F0',
    closet: '#F2F0EB',
  }
  return plan.rooms
    .map((r) => {
      const fill = fillByType[r.type] ?? '#F7F7F4'
      return `<polygon points="${polyStr(r.polygon)}" fill="${fill}" />`
    })
    .join('\n')
}

/** 2. 极轻室内地面细节（客厅大地毯、厨房地砖区、主卧床下地毯） */
function renderRugsAndZones() {
  const parts = []
  // 客厅大地毯（2800 × 3600 centered at 12450, 7650）
  parts.push(
    `<rect x="${tx(12450 - 1650)}" y="${ty(7650 - 1800)}" width="${len(3300)}" height="${len(3600)}" rx="6" fill="#ECEAE3" stroke="#DBD7CE" stroke-width="1" />`,
  )
  // 主卧温柔地毯（King 床下）
  parts.push(
    `<rect x="${tx(240)}" y="${ty(2250)}" width="${len(2950)}" height="${len(2800)}" rx="4" fill="#ECE7DF" stroke="#DED8CE" stroke-width="0.9" />`,
  )
  // 厨房区域极浅灰微铺砖
  parts.push(
    `<rect x="${tx(10080)}" y="${ty(12520)}" width="${len(5120)}" height="${len(4040)}" fill="url(#pat-wet-soft)" />`,
  )
  return parts.join('\n')
}

/** 3. 精细家具与双车轮廓（严格对齐 VILLA_GARAGE_180_PLAN 真实毫米坐标） */
function drawCar(cx, cy, wMm, lMm, bodyHex) {
  const x = tx(cx - wMm / 2)
  const y = ty(cy - lMm / 2)
  const w = len(wMm)
  const h = len(lMm)
  const r = len(460)
  const glass = '#CBD5DF'
  return `
  <g filter="url(#soft-shadow)">
    <!-- 车身轮廓（车头朝南 y=19700 面向车库门） -->
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" ry="${r * 1.15}" fill="${bodyHex}" stroke="#50565D" stroke-width="1.35" />
    <!-- 车顶全景天幕与前后风挡 -->
    <rect x="${x + w * 0.14}" y="${y + h * 0.22}" width="${w * 0.72}" height="${h * 0.56}" rx="${w * 0.18}" fill="${glass}" stroke="#5A636C" stroke-width="0.9" opacity="0.88" />
    <!-- 车顶内嵌高光 -->
    <rect x="${x + w * 0.19}" y="${y + h * 0.34}" width="${w * 0.62}" height="${h * 0.28}" rx="${w * 0.1}" fill="${bodyHex}" opacity="0.65" />
    <!-- 引擎盖腰线 -->
    <line x1="${x + w * 0.22}" y1="${y + h * 0.78}" x2="${x + w * 0.2}" y2="${y + h * 0.94}" stroke="#50565D" stroke-width="0.7" opacity="0.45" />
    <line x1="${x + w * 0.78}" y1="${y + h * 0.78}" x2="${x + w * 0.8}" y2="${y + h * 0.94}" stroke="#50565D" stroke-width="0.7" opacity="0.45" />
    <!-- 后视镜 -->
    <rect x="${x - w * 0.08}" y="${y + h * 0.63}" width="${w * 0.09}" height="${h * 0.055}" rx="2.5" fill="${bodyHex}" stroke="#50565D" stroke-width="0.9" />
    <rect x="${x + w * 0.99}" y="${y + h * 0.63}" width="${w * 0.09}" height="${h * 0.055}" rx="2.5" fill="${bodyHex}" stroke="#50565D" stroke-width="0.9" />
    <!-- 车位标线 -->
    <text x="${tx(cx)}" y="${ty(cy + 140)}" text-anchor="middle" font-size="9.5" font-weight="600" fill="${bodyHex === '#4c5059' ? '#F3F4F6' : '#4B5563'}" letter-spacing="0.08em" opacity="0.88">EV</text>
  </g>`
}

function drawBed(xMm, yMm, wMm, dMm, headSide = 'west') {
  const x = tx(xMm)
  const y = ty(yMm)
  const w = len(wMm)
  const h = len(dMm)
  let pillows = ''
  let fold = ''
  if (headSide === 'west') {
    const pw = w * 0.2
    const ph = h * 0.32
    pillows = `
      <rect x="${x + w * 0.06}" y="${y + h * 0.12}" width="${pw}" height="${ph}" rx="4" fill="#FFFFFF" stroke="#858B91" stroke-width="0.9" />
      <rect x="${x + w * 0.06}" y="${y + h * 0.56}" width="${pw}" height="${ph}" rx="4" fill="#FFFFFF" stroke="#858B91" stroke-width="0.9" />
    `
    fold = `<line x1="${x + w * 0.35}" y1="${y}" x2="${x + w * 0.35}" y2="${y + h}" stroke="#A0A5AA" stroke-width="0.9" />`
  } else if (headSide === 'south') {
    const pw = w * 0.32
    const ph = h * 0.2
    pillows = `
      <rect x="${x + w * 0.12}" y="${y + h * 0.74}" width="${pw}" height="${ph}" rx="4" fill="#FFFFFF" stroke="#858B91" stroke-width="0.9" />
      <rect x="${x + w * 0.56}" y="${y + h * 0.74}" width="${pw}" height="${ph}" rx="4" fill="#FFFFFF" stroke="#858B91" stroke-width="0.9" />
    `
    fold = `<line x1="${x}" y1="${y + h * 0.65}" x2="${x + w}" y2="${y + h * 0.65}" stroke="#A0A5AA" stroke-width="0.9" />`
  } else if (headSide === 'east') {
    const pw = w * 0.2
    const ph = h * 0.32
    pillows = `
      <rect x="${x + w * 0.74}" y="${y + h * 0.12}" width="${pw}" height="${ph}" rx="4" fill="#FFFFFF" stroke="#858B91" stroke-width="0.9" />
      <rect x="${x + w * 0.74}" y="${y + h * 0.56}" width="${pw}" height="${ph}" rx="4" fill="#FFFFFF" stroke="#858B91" stroke-width="0.9" />
    `
    fold = `<line x1="${x + w * 0.65}" y1="${y}" x2="${x + w * 0.65}" y2="${y + h}" stroke="#A0A5AA" stroke-width="0.9" />`
  }
  return `
  <g filter="url(#furn-shadow)">
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3.5" fill="#FFFFFF" stroke="#6E747A" stroke-width="1.15" />
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3.5" fill="#F9F8F5" fill-opacity="0.4" />
    ${fold}
    ${pillows}
  </g>`
}

function drawChair(cx, cy, rotDeg = 0, wMm = 440, dMm = 440) {
  return `<rect x="${tx(cx) - len(wMm) / 2}" y="${ty(cy) - len(dMm) / 2}" width="${len(wMm)}" height="${len(dMm)}" rx="4" fill="#FFFFFF" stroke="#7A8087" stroke-width="1" transform="rotate(${rotDeg} ${tx(cx)} ${ty(cy)})" />`
}

function drawFurniture() {
  const f = []

  // 双车位标线与两辆 Model 3
  f.push(
    `<rect x="${tx(560)}" y="${ty(13120)}" width="${len(2980)}" height="${len(5760)}" rx="6" fill="none" stroke="#B6BDC4" stroke-width="1" stroke-dasharray="6 5" />`,
    `<rect x="${tx(3660)}" y="${ty(13120)}" width="${len(2980)}" height="${len(5760)}" rx="6" fill="none" stroke="#B6BDC4" stroke-width="1" stroke-dasharray="6 5" />`,
    drawCar(2050, 15950, 1980, 4720, '#F1EEE8'),
    drawCar(5150, 15950, 1980, 4720, '#595E67'),
  )

  // 户外露台：餐桌 + 6 椅 + 庭院乔木 + LC4 躺椅 + 休闲圆桌与两张编藤椅
  f.push(
    `<g filter="url(#furn-shadow)">
      <rect x="${tx(9800)}" y="${ty(2160)}" width="${len(2100)}" height="${len(980)}" rx="4" fill="#DFD4C2" stroke="#7B6E5B" stroke-width="1.15" />
    </g>`,
    drawChair(10250, 1930, 0),
    drawChair(10850, 1930, 0),
    drawChair(11450, 1930, 0),
    drawChair(10250, 3370, 0),
    drawChair(10850, 3370, 0),
    drawChair(11450, 3370, 0),
    // 露台休闲圆茶几 + 两张编藤椅
    `<circle cx="${tx(13250)}" cy="${ty(2550)}" r="${len(360)}" fill="#FFFFFF" stroke="#7B6E5B" stroke-width="1.1" />`,
    `<circle cx="${tx(14100)}" cy="${ty(1750)}" r="${len(380)}" fill="#F6F2EB" stroke="#7B6E5B" stroke-width="1.05" />`,
    `<circle cx="${tx(14100)}" cy="${ty(3350)}" r="${len(380)}" fill="#F6F2EB" stroke="#7B6E5B" stroke-width="1.05" />`,
    // LC4 躺椅
    `<g filter="url(#furn-shadow)">
      <rect x="${tx(8110)}" y="${ty(2050)}" width="${len(780)}" height="${len(1850)}" rx="5" fill="#F8F5EF" stroke="#7B6E5B" stroke-width="1.05" />
      <line x1="${tx(8110)}" y1="${ty(2550)}" x2="${tx(8890)}" y2="${ty(2550)}" stroke="#9C8F7C" stroke-width="0.9" />
    </g>`,
    // 庭院景观乔木
    `<g opacity="0.88">
      <circle cx="${tx(8420)}" cy="${ty(980)}" r="${len(680)}" fill="#B8CCA9" stroke="#7C9A6E" stroke-width="1" />
      <circle cx="${tx(8180)}" cy="${ty(780)}" r="${len(380)}" fill="#C6D7B8" />
      <circle cx="${tx(8680)}" cy="${ty(1140)}" r="${len(340)}" fill="#ABC29B" />
      <circle cx="${tx(8420)}" cy="${ty(980)}" r="3.5" fill="#6B7E5E" />
    </g>`,
  )

  // 玄关：通顶收纳柜 + 换鞋凳
  f.push(
    `<rect x="${tx(9580)}" y="${ty(13440)}" width="${len(420)}" height="${len(2200)}" fill="#ECEAE5" stroke="#7A8087" stroke-width="1" />`,
    `<line x1="${tx(9580)}" y1="${ty(13440)}" x2="${tx(10000)}" y2="${ty(15640)}" stroke="#B0B5BA" stroke-width="0.8" />`,
    `<line x1="${tx(10000)}" y1="${ty(13440)}" x2="${tx(9580)}" y2="${ty(15640)}" stroke="#B0B5BA" stroke-width="0.8" />`,
    `<rect x="${tx(7320)}" y="${ty(15120)}" width="${len(420)}" height="${len(1050)}" rx="3" fill="#FFFFFF" stroke="#7A8087" stroke-width="1" />`,
  )

  // 客厅：宽幅 L 型沙发（靠东墙 x=14880 面朝西）+ 双拼圆形茶几 + 电视柜
  f.push(
    `<g filter="url(#furn-shadow)">
      <!-- L 型沙发主体 + 贵妃榻 -->
      <path d="M ${tx(14100)},${ty(6050)} L ${tx(15050)},${ty(6050)} L ${tx(15050)},${ty(9250)} L ${tx(13300)},${ty(9250)} L ${tx(13300)},${ty(8320)} L ${tx(14100)},${ty(8320)} Z"
        fill="#FFFFFF" stroke="#6E747A" stroke-width="1.2" stroke-linejoin="round" />
      <rect x="${tx(14800)}" y="${ty(6050)}" width="${len(250)}" height="${len(3200)}" fill="#ECEAE4" stroke="#7A8087" stroke-width="0.8" />
      <rect x="${tx(13300)}" y="${ty(9000)}" width="${len(1750)}" height="${len(250)}" fill="#ECEAE4" stroke="#7A8087" stroke-width="0.8" />
      <line x1="${tx(14100)}" y1="${ty(7150)}" x2="${tx(14800)}" y2="${ty(7150)}" stroke="#A0A5AA" stroke-width="0.85" />
    </g>`,
    // 双拼圆形岩板茶几（正圆！）
    `<g filter="url(#furn-shadow)">
      <circle cx="${tx(12150)}" cy="${ty(7420)}" r="${len(500)}" fill="#FFFFFF" stroke="#6E747A" stroke-width="1.15" />
      <circle cx="${tx(11760)}" cy="${ty(7920)}" r="${len(330)}" fill="#F0EEE9" stroke="#6E747A" stroke-width="1.1" />
    </g>`,
    // 电视柜（贴半高电视墙东侧）
    `<rect x="${tx(9540)}" y="${ty(6425)}" width="${len(420)}" height="${len(2200)}" rx="2" fill="#FFFFFF" stroke="#6E747A" stroke-width="1.05" />`,
    // 空气净化器
    `<circle cx="${tx(10450)}" cy="${ty(5200)}" r="${len(220)}" fill="#FFFFFF" stroke="#7A8087" stroke-width="1" />`,
  )

  // 餐厅：6 人长餐桌 + 4 椅
  f.push(
    `<g filter="url(#furn-shadow)">
      <rect x="${tx(12575)}" y="${ty(11625)}" width="${len(1050)}" height="${len(1950)}" rx="5" fill="#FFFFFF" stroke="#6E747A" stroke-width="1.2" />
    </g>`,
    drawChair(12240, 12150, 0),
    drawChair(12240, 13050, 0),
    drawChair(13960, 12150, 0),
    drawChair(13960, 13050, 0),
  )

  // L 型厨房（西侧 W_ENTRY_E x=10155 + 南侧 W_EXT_S_KITCHEN y=16440）
  f.push(
    // 西排地柜 + 冰箱 + 灶具
    `<rect x="${tx(10155)}" y="${ty(12560)}" width="${len(680)}" height="${len(3880)}" fill="#EDECE7" stroke="#72787E" stroke-width="1.1" />`,
    // 南排地柜 + 窗下水槽
    `<rect x="${tx(10155)}" y="${ty(15840)}" width="${len(4920)}" height="${len(600)}" fill="#EDECE7" stroke="#72787E" stroke-width="1.1" />`,
    // 双开门冰箱
    `<rect x="${tx(10155)}" y="${ty(12570)}" width="${len(680)}" height="${len(900)}" fill="#FFFFFF" stroke="#6E747A" stroke-width="1.1" />`,
    `<line x1="${tx(10155)}" y1="${ty(13020)}" x2="${tx(10835)}" y2="${ty(13020)}" stroke="#9BA1A7" stroke-width="0.9" />`,
    // 电磁炉灶台（两圈）
    `<rect x="${tx(10220)}" y="${ty(14180)}" width="${len(540)}" height="${len(820)}" rx="3" fill="#FFFFFF" stroke="#6E747A" stroke-width="1" />`,
    `<circle cx="${tx(10490)}" cy="${ty(14400)}" r="${len(145)}" fill="none" stroke="#6E747A" stroke-width="1" />`,
    `<circle cx="${tx(10490)}" cy="${ty(14780)}" r="${len(175)}" fill="none" stroke="#6E747A" stroke-width="1" />`,
    // 窗下双槽水槽
    `<rect x="${tx(11960)}" y="${ty(15910)}" width="${len(1120)}" height="${len(460)}" rx="3" fill="#FFFFFF" stroke="#6E747A" stroke-width="1" />`,
    `<rect x="${tx(12030)}" y="${ty(15970)}" width="${len(470)}" height="${len(340)}" rx="2" fill="#E3EAEB" stroke="#7A8087" stroke-width="0.85" />`,
    `<rect x="${tx(12540)}" y="${ty(15970)}" width="${len(470)}" height="${len(340)}" rx="2" fill="#E3EAEB" stroke="#7A8087" stroke-width="0.85" />`,
  )

  // 主卧：King 大床 + 床头柜 + 临窗书桌 + 衣柜
  f.push(
    drawBed(130, 2750, 2200, 1950, 'west'),
    `<rect x="${tx(130)}" y="${ty(2180)}" width="${len(520)}" height="${len(480)}" rx="2.5" fill="#FFFFFF" stroke="#7A8087" stroke-width="1" />`,
    `<rect x="${tx(130)}" y="${ty(4780)}" width="${len(520)}" height="${len(480)}" rx="2.5" fill="#FFFFFF" stroke="#7A8087" stroke-width="1" />`,
    // 书桌（北窗下）
    `<rect x="${tx(130)}" y="${ty(450)}" width="${len(1200)}" height="${len(580)}" rx="2" fill="#FFFFFF" stroke="#7A8087" stroke-width="1" />`,
    // 嵌入式衣柜（南墙）
    `<rect x="${tx(800)}" y="${ty(5400)}" width="${len(2200)}" height="${len(575)}" fill="#ECEAE5" stroke="#7A8087" stroke-width="1" />`,
    `<line x1="${tx(800)}" y1="${ty(5400)}" x2="${tx(3000)}" y2="${ty(5975)}" stroke="#B0B5BA" stroke-width="0.75" />`,
    `<line x1="${tx(3000)}" y1="${ty(5400)}" x2="${tx(800)}" y2="${ty(5975)}" stroke="#B0B5BA" stroke-width="0.75" />`,
  )

  // 南次卧双人床（靠南墙）
  f.push(drawBed(1250, 7470, 1600, 2050, 'south'))

  // 北次卧双人床（靠东墙）
  f.push(drawBed(5270, 1100, 2050, 1700, 'east'))

  // 步入式衣帽间通顶衣柜
  f.push(
    `<rect x="${tx(6780)}" y="${ty(4050)}" width="${len(540)}" height="${len(2350)}" fill="#ECEAE5" stroke="#7A8087" stroke-width="1" />`,
    `<line x1="${tx(6780)}" y1="${ty(4050)}" x2="${tx(7320)}" y2="${ty(6400)}" stroke="#B0B5BA" stroke-width="0.75" />`,
    `<line x1="${tx(7320)}" y1="${ty(4050)}" x2="${tx(6780)}" y2="${ty(6400)}" stroke="#B0B5BA" stroke-width="0.75" />`,
  )

  // 主卫：嵌入式浴缸 + 双盆浴室柜 + 智能马桶
  f.push(
    `<g filter="url(#furn-shadow)">
      <rect x="${tx(4820)}" y="${ty(10380)}" width="${len(920)}" height="${len(1980)}" rx="6" fill="#FFFFFF" stroke="#6E747A" stroke-width="1.15" />
      <rect x="${tx(4920)}" y="${ty(10490)}" width="${len(720)}" height="${len(1760)}" rx="22" fill="#E3ECEE" stroke="#7A8E96" stroke-width="0.95" />
      <circle cx="${tx(5280)}" cy="${ty(10780)}" r="3" fill="#7A8E96" />
    </g>`,
    // 双盆浴室柜（南墙贴 W_GARAGE_N）
    `<rect x="${tx(3020)}" y="${ty(11880)}" width="${len(1550)}" height="${len(540)}" fill="#FFFFFF" stroke="#6E747A" stroke-width="1.1" />`,
    `<ellipse cx="${tx(3440)}" cy="${ty(12150)}" rx="${len(220)}" ry="${len(160)}" fill="#E3ECEE" stroke="#7A8E96" stroke-width="0.9" />`,
    `<ellipse cx="${tx(4160)}" cy="${ty(12150)}" rx="${len(220)}" ry="${len(160)}" fill="#E3ECEE" stroke="#7A8E96" stroke-width="0.9" />`,
    // 主卫马桶
    `<rect x="${tx(2920)}" y="${ty(10180)}" width="${len(220)}" height="${len(400)}" rx="2" fill="#FFFFFF" stroke="#6E747A" stroke-width="1" />`,
    `<ellipse cx="${tx(3320)}" cy="${ty(10380)}" rx="${len(240)}" ry="${len(185)}" fill="#FFFFFF" stroke="#6E747A" stroke-width="1.05" />`,
  )

  // 客卫马桶
  f.push(
    `<rect x="${tx(6320)}" y="${ty(12220)}" width="${len(400)}" height="${len(200)}" rx="2" fill="#FFFFFF" stroke="#6E747A" stroke-width="1" />`,
    `<ellipse cx="${tx(6520)}" cy="${ty(11960)}" rx="${len(185)}" ry="${len(240)}" fill="#FFFFFF" stroke="#6E747A" stroke-width="1.05" />`,
  )

  // 洗衣房洗烘一体机
  f.push(
    `<rect x="${tx(5950)}" y="${ty(9480)}" width="${len(640)}" height="${len(620)}" rx="4" fill="#FFFFFF" stroke="#6E747A" stroke-width="1.1" />`,
    `<circle cx="${tx(6270)}" cy="${ty(9790)}" r="${len(200)}" fill="#E5ECEE" stroke="#7A8E96" stroke-width="0.9" />`,
  )

  // 设备锅炉间壁挂炉 + 家政洗手盆
  f.push(
    `<rect x="${tx(1020)}" y="${ty(9700)}" width="${len(860)}" height="${len(420)}" rx="3" fill="#FFFFFF" stroke="#6E747A" stroke-width="1.05" />`,
    `<rect x="${tx(130)}" y="${ty(10620)}" width="${len(480)}" height="${len(720)}" rx="3" fill="#FFFFFF" stroke="#6E747A" stroke-width="1" />`,
    `<ellipse cx="${tx(370)}" cy="${ty(10980)}" rx="${len(155)}" ry="${len(220)}" fill="#E3ECEE" stroke="#7A8E96" stroke-width="0.85" />`,
  )

  return f.join('\n')
}

/** 4. 承重外墙、内隔墙与半高电视墙 */
function renderWalls() {
  return plan.walls
    .map((w) => {
      const fill = w.type === 'exterior' ? '#565A5F' : w.type === 'half' ? '#8C9298' : '#70757B'
      const thickness = w.thickness ?? (w.type === 'exterior' ? 240 : 150)
      const cap = w.type === 'exterior' ? 'square' : 'square'
      return `<line x1="${tx(w.start[0])}" y1="${ty(w.start[1])}" x2="${tx(w.end[0])}" y2="${ty(w.end[1])}" stroke="${fill}" stroke-width="${len(thickness)}" stroke-linecap="${cap}" />`
    })
    .join('\n')
}

/** 5. 全部门窗洞口（抹白墙洞 + 双线窗户 / 门叶与开启弧 / 5890mm 车库电动门） */
function renderOpenings() {
  const parts = []
  for (const op of plan.openings) {
    const w = wallById.get(op.wallId)
    if (!w) continue
    const { ux, uy, nx, ny } = wallVec(w)
    const thick = w.thickness ?? (w.type === 'exterior' ? 240 : 150)
    const cx = w.start[0] + ux * op.offsetAlongWall
    const cy = w.start[1] + uy * op.offsetAlongWall
    const ax = cx - ux * (op.width / 2)
    const ay = cy - uy * (op.width / 2)
    const bx = cx + ux * (op.width / 2)
    const by = cy + uy * (op.width / 2)

    // 先抹白开口段
    parts.push(
      `<line x1="${tx(ax)}" y1="${ty(ay)}" x2="${tx(bx)}" y2="${ty(by)}" stroke="#FAFAF7" stroke-width="${len(thick + 32)}" stroke-linecap="butt" />`,
    )

    if (op.type === 'floor_window' || op.type === 'standard_window') {
      const off = thick * 0.24
      parts.push(
        `<line x1="${tx(ax + nx * off)}" y1="${ty(ay + ny * off)}" x2="${tx(bx + nx * off)}" y2="${ty(by + ny * off)}" stroke="#6FA2C2" stroke-width="1.35" />`,
        `<line x1="${tx(ax - nx * off)}" y1="${ty(ay - ny * off)}" x2="${tx(bx - nx * off)}" y2="${ty(by - ny * off)}" stroke="#6FA2C2" stroke-width="1.35" />`,
        `<line x1="${tx(ax)}" y1="${ty(ay)}" x2="${tx(bx)}" y2="${ty(by)}" stroke="#CFE3EE" stroke-width="${len(thick * 0.34)}" />`,
      )
      continue
    }

    if (op.type === 'sliding_door') {
      parts.push(
        `<line x1="${tx(ax + nx * 30)}" y1="${ty(ay + ny * 30)}" x2="${tx(cx + nx * 30)}" y2="${ty(cy + ny * 30)}" stroke="#6A7F8D" stroke-width="2" />`,
        `<line x1="${tx(cx - nx * 30)}" y1="${ty(cy - ny * 30)}" x2="${tx(bx - nx * 30)}" y2="${ty(by - ny * 30)}" stroke="#6A7F8D" stroke-width="2" />`,
      )
      continue
    }

    if (op.type === 'garage_door') {
      parts.push(
        `<line x1="${tx(ax)}" y1="${ty(ay)}" x2="${tx(bx)}" y2="${ty(by)}" stroke="#5A6168" stroke-width="2" stroke-dasharray="10 6" />`,
        `<rect x="${tx(Math.min(ax, bx))}" y="${ty(ay - 40)}" width="${len(op.width)}" height="${len(80)}" fill="none" stroke="#5A6168" stroke-width="1.1" />`,
      )
      continue
    }

    // 平开门（门叶 + 90° 开启弧）
    const sign = op.swingSide === 'left' ? -1 : 1
    const hx = op.hingeAt === 'end' ? bx : ax
    const hy = op.hingeAt === 'end' ? by : ay
    const lx = op.hingeAt === 'end' ? ax : bx
    const ly = op.hingeAt === 'end' ? ay : by
    const ox = hx + nx * sign * op.width
    const oy = hy + ny * sign * op.width
    const cross = (lx - hx) * (oy - hy) - (ly - hy) * (ox - hx)
    const sweep = cross >= 0 ? 1 : 0
    parts.push(
      `<line x1="${tx(hx)}" y1="${ty(hy)}" x2="${tx(ox)}" y2="${ty(oy)}" stroke="#5E646A" stroke-width="1.7" />`,
      `<path d="M ${tx(ox)} ${ty(oy)} A ${len(op.width)} ${len(op.width)} 0 0 ${sweep} ${tx(lx)} ${ty(ly)}" fill="none" stroke="#9AA0A6" stroke-width="1" stroke-dasharray="3 2.5" />`,
    )
  }
  return parts.join('\n')
}

/** 6. 极淡建筑水印字样（避免抢夺上层 2D 点位图与房间标注层级） */
function renderSubtleLabels() {
  const labels = [
    ['MASTER ROOM', 2100, 1520],
    ['BED ROOM', 5600, 3250],
    ['BED ROOM', 2050, 6950],
    ['LIVING ROOM', 12450, 5650],
    ['DINING ROOM', 13100, 14050],
    ['KITCHEN', 12750, 15050],
    ['GARAGE · 2 EV', 3610, 19220],
    ['TERRACE', 11400, 3950],
    ['PORCH', 8650, 18150],
  ]
  return labels
    .map(
      ([txt, x, y]) =>
        `<text x="${tx(x)}" y="${ty(y)}" text-anchor="middle" font-size="8.5" font-weight="500" letter-spacing="0.14em" fill="#8D9399" opacity="0.6">${escapeXml(txt)}</text>`,
    )
    .join('\n')
}

/** 7. 建筑图纸外围毫米尺寸标尺 + 极简指北针 */
function renderDimensionsAndCompass() {
  const tick = (x1, y1, x2, y2, label, lx, ly, vertical = false) => {
    const t = 4.5
    const ticks = vertical
      ? `<line x1="${x1 - t}" y1="${y1}" x2="${x1 + t}" y2="${y1}" stroke="#82888E" stroke-width="0.9" />
         <line x1="${x2 - t}" y1="${y2}" x2="${x2 + t}" y2="${y2}" stroke="#82888E" stroke-width="0.9" />`
      : `<line x1="${x1}" y1="${y1 - t}" x2="${x1}" y2="${y1 + t}" stroke="#82888E" stroke-width="0.9" />
         <line x1="${x2}" y1="${y2 - t}" x2="${x2}" y2="${y2 + t}" stroke="#82888E" stroke-width="0.9" />`
    return `
      <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#9AA0A6" stroke-width="0.85" />
      ${ticks}
      <text x="${lx}" y="${ly}" text-anchor="middle" font-size="9.5" fill="#686E74" font-variant-numeric="tabular-nums"${vertical ? ` transform="rotate(-90 ${lx} ${ly})"` : ''}>${label}</text>`
  }

  const topY1 = OY - 44
  const topY2 = OY - 76
  const botY1 = VILLA_180_CANVAS.south + 44
  const botY2 = VILLA_180_CANVAS.south + 76
  const leftX1 = OX - 44
  const rightX1 = VILLA_180_CANVAS.east + 44
  const rightX2 = VILLA_180_CANVAS.east + 76

  return [
    // 顶部总宽 & 分段
    tick(tx(0), topY1, tx(7400), topY1, '7400', tx(3700), topY1 - 6),
    tick(tx(7400), topY1, tx(15200), topY1, '7800', tx(11300), topY1 - 6),
    tick(tx(0), topY2, tx(15200), topY2, '15200', tx(7600), topY2 - 6),
    // 底部总宽 & 分段
    tick(tx(0), botY1, tx(7220), botY1, '7220', tx(3610), botY1 + 13),
    tick(tx(7220), botY1, tx(10080), botY1, '2860', tx(8650), botY1 + 13),
    tick(tx(10080), botY1, tx(15200), botY1, '5120', tx(12640), botY1 + 13),
    tick(tx(0), botY2, tx(15200), botY2, '15200 mm', tx(7600), botY2 + 13),
    // 左侧总高
    tick(leftX1, ty(0), leftX1, ty(19700), '19700', leftX1 - 8, ty(9850), true),
    // 右侧分段与总高
    tick(rightX1, ty(0), rightX1, ty(4500), '4500', rightX1 + 12, ty(2250), true),
    tick(rightX1, ty(4500), rightX1, ty(16560), '12060', rightX1 + 12, ty(10530), true),
    tick(rightX1, ty(16560), rightX1, ty(19700), '3140', rightX1 + 12, ty(18130), true),
    tick(rightX2, ty(0), rightX2, ty(19700), '19700 mm', rightX2 + 12, ty(9850), true),
    // 极简指北针（右下空白角）
    `<g transform="translate(${VILLA_180_CANVAS.width - 78}, ${VILLA_180_CANVAS.height - 62})">
      <circle cx="0" cy="0" r="18" fill="none" stroke="#9AA0A6" stroke-width="0.9" />
      <polygon points="0,-13 5,6 0,2 -5,6" fill="#565A5F" />
      <text x="0" y="-22" text-anchor="middle" font-size="9" font-weight="600" fill="#565A5F" letter-spacing="0.1em">N</text>
    </g>`,
    // 建筑图名小注（左下空白角）
    `<text x="${OX}" y="${VILLA_180_CANVAS.height - 28}" font-size="9.5" fill="#82888E" letter-spacing="0.08em">VILLA GARAGE 180 · 15.2m × 19.7m · 1:1</text>`,
  ].join('\n')
}

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${VILLA_180_CANVAS.width}" height="${VILLA_180_CANVAS.height}" viewBox="0 0 ${VILLA_180_CANVAS.width} ${VILLA_180_CANVAS.height}">
  <defs>
    <pattern id="pat-deck" width="12" height="12" patternUnits="userSpaceOnUse">
      <rect width="12" height="12" fill="#EAE2D3" />
      <line x1="0" y1="6" x2="12" y2="6" stroke="#D8CEBC" stroke-width="0.9" />
      <line x1="0" y1="12" x2="12" y2="12" stroke="#D5CBB8" stroke-width="0.9" />
    </pattern>
    <pattern id="pat-wet" width="18" height="18" patternUnits="userSpaceOnUse">
      <rect width="18" height="18" fill="#EBF0F2" />
      <path d="M 18 0 L 0 0 0 18" fill="none" stroke="#DBE3E6" stroke-width="0.7" />
    </pattern>
    <pattern id="pat-wet-soft" width="22" height="22" patternUnits="userSpaceOnUse">
      <rect width="22" height="22" fill="#F2F4F3" fill-opacity="0.7" />
      <path d="M 22 0 L 0 0 0 22" fill="none" stroke="#E2E6E5" stroke-width="0.65" />
    </pattern>
    <filter id="soft-shadow" x="-15%" y="-15%" width="130%" height="130%">
      <feDropShadow dx="0" dy="2" stdDeviation="2.2" flood-color="#1f2937" flood-opacity="0.1" />
    </filter>
    <filter id="furn-shadow" x="-15%" y="-15%" width="130%" height="130%">
      <feDropShadow dx="0" dy="1" stdDeviation="1.1" flood-color="#1f2937" flood-opacity="0.06" />
    </filter>
  </defs>
  <style>
    text { font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, sans-serif; }
  </style>
  <!-- 柔和白纸建筑图底 -->
  <rect width="${VILLA_180_CANVAS.width}" height="${VILLA_180_CANVAS.height}" fill="#F6F7F5" />
  ${renderRooms()}
  ${renderRugsAndZones()}
  ${drawFurniture()}
  ${renderWalls()}
  ${renderOpenings()}
  ${renderSubtleLabels()}
  ${renderDimensionsAndCompass()}
</svg>`

const html = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;width:${VILLA_180_CANVAS.width}px;height:${VILLA_180_CANVAS.height}px;overflow:hidden;background:#F6F7F5;}</style></head><body>${svg}</body></html>`

const outPath = path.join(ROOT, 'public/brand/villa-garage-180-2d.png')
fs.mkdirSync(path.dirname(outPath), { recursive: true })

const browser = await chromium.launch({ headless: true })
try {
  const ctx = await browser.newContext({
    viewport: { width: VILLA_180_CANVAS.width, height: VILLA_180_CANVAS.height },
    deviceScaleFactor: 1,
  })
  const page = await ctx.newPage()
  await page.setContent(html, { waitUntil: 'load' })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: outPath, fullPage: false })
  await ctx.close()
} finally {
  await browser.close()
}

const stat = fs.statSync(outPath)
console.log(
  `Generated ${path.relative(ROOT, outPath)} (${VILLA_180_CANVAS.width}x${VILLA_180_CANVAS.height}, ${(stat.size / 1024).toFixed(1)} KB)`,
)

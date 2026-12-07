'use client'

import * as THREE from 'three'

import {
  ARCHITECTURAL_FURNITURE,
  ARCHITECTURAL_WALLS,
  ARCHITECTURAL_WINDOWS,
  PLAN_BOUNDS,
  RESIDENCE_ROOMS,
} from './stage-data'

/**
 * 100% 本地程序化建筑制图纸贴图工厂（零外部 CDN/图片请求）：
 * 1. `createCleanCadTexture`：暖白棉纸 #EFEBE2 + 轴号气泡 A–E / 1–4 + 尺寸线 + 指北针 + 精准 CAD 平面线稿
 * 2. `createMessySketchTexture`：模拟手机翻拍/手绘草图与杂乱手写批注，供 Stage 02 朱红扫描波实时剥离拉直
 *
 * 贴图覆盖世界平面 X ∈ [-9.6, +9.6]（19.2 m）、Z ∈ [-6.8, +6.8]（13.6 m），
 * 让 13.6 m × 9.2 m 的主体住宅四周留足优雅的建筑图框、轴号与尺寸链呼吸感。
 */
export const SHEET_WORLD_W = 19.2
export const SHEET_WORLD_D = 13.6

const TEX_W = 2048
const TEX_H = Math.round((TEX_W * SHEET_WORLD_D) / SHEET_WORLD_W) // 1451

function worldToCanvas(x: number, z: number): [number, number] {
  const u = (x + SHEET_WORLD_W * 0.5) / SHEET_WORLD_W
  const v = (z + SHEET_WORLD_D * 0.5) / SHEET_WORLD_D
  return [u * TEX_W, v * TEX_H]
}

function metersToPxX(m: number): number {
  return (m / SHEET_WORLD_W) * TEX_W
}

function metersToPxZ(m: number): number {
  return (m / SHEET_WORLD_D) * TEX_H
}

function seededRand(seedStart: number) {
  let s = seedStart >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** 填充暖白棉质绘图纸基底与细微纸张颗粒 */
function fillDraftingPaper(ctx: CanvasRenderingContext2D, baseHex: string, seed: number) {
  ctx.fillStyle = baseHex
  ctx.fillRect(0, 0, TEX_W, TEX_H)

  const rand = seededRand(seed)
  // 微妙建筑硫酸纸/棉纸纤维颗粒
  for (let i = 0; i < 6500; i++) {
    const px = rand() * TEX_W
    const py = rand() * TEX_H
    const r = 0.8 + rand() * 1.8
    ctx.fillStyle = rand() > 0.5 ? 'rgba(29, 29, 31, 0.024)' : 'rgba(255, 252, 245, 0.05)'
    ctx.fillRect(px, py, r, r)
  }
}

/** 绘制建筑规范图框、细密网格、轴号气泡 (A-E / 1-4)、尺寸链与指北针 */
function drawArchitecturalFrame(ctx: CanvasRenderingContext2D) {
  // 1. 细腻建筑模数网格（0.5 m 细线 + 2.0 m 主线）
  ctx.save()
  for (let gx = -9; gx <= 9; gx += 0.5) {
    const [cx] = worldToCanvas(gx, 0)
    const isMajor = Math.abs(gx % 2) < 0.01
    ctx.strokeStyle = isMajor ? 'rgba(29, 29, 31, 0.065)' : 'rgba(29, 29, 31, 0.028)'
    ctx.lineWidth = isMajor ? 1.2 : 0.7
    ctx.beginPath()
    ctx.moveTo(cx, 56)
    ctx.lineTo(cx, TEX_H - 56)
    ctx.stroke()
  }
  for (let gz = -6; gz <= 6; gz += 0.5) {
    const [, cy] = worldToCanvas(0, gz)
    const isMajor = Math.abs(gz % 2) < 0.01
    ctx.strokeStyle = isMajor ? 'rgba(29, 29, 31, 0.065)' : 'rgba(29, 29, 31, 0.028)'
    ctx.lineWidth = isMajor ? 1.2 : 0.7
    ctx.beginPath()
    ctx.moveTo(56, cy)
    ctx.lineTo(TEX_W - 56, cy)
    ctx.stroke()
  }

  // 2. 双层建筑图纸边框
  ctx.strokeStyle = 'rgba(29, 29, 31, 0.28)'
  ctx.lineWidth = 2
  ctx.strokeRect(42, 42, TEX_W - 84, TEX_H - 84)
  ctx.strokeStyle = 'rgba(29, 29, 31, 0.14)'
  ctx.lineWidth = 1
  ctx.strokeRect(54, 54, TEX_W - 108, TEX_H - 108)

  // 3. 轴线与轴号气泡：横向 A-E，纵向 1-4
  const xAxes: ReadonlyArray<readonly [string, number]> = [
    ['A', -6.8],
    ['B', -3.4],
    ['C', -1.0],
    ['D', 2.8],
    ['E', 6.8],
  ]
  const zAxes: ReadonlyArray<readonly [string, number]> = [
    ['1', -4.6],
    ['2', -1.6],
    ['3', 0.0],
    ['4', 4.6],
  ]

  ctx.font = '600 18px ui-monospace, SFMono-Regular, Menlo, monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  for (const [label, wx] of xAxes) {
    const [cx, topY] = worldToCanvas(wx, -PLAN_BOUNDS.halfD - 1.15)
    const [, botY] = worldToCanvas(wx, PLAN_BOUNDS.halfD + 1.15)
    // 点划线轴线
    ctx.save()
    ctx.setLineDash([14, 7, 3, 7])
    ctx.strokeStyle = 'rgba(29, 29, 31, 0.18)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(cx, topY + 20)
    ctx.lineTo(cx, botY - 20)
    ctx.stroke()
    ctx.restore()

    for (const cy of [topY, botY]) {
      ctx.beginPath()
      ctx.arc(cx, cy, 17, 0, Math.PI * 2)
      ctx.fillStyle = '#EFEBE2'
      ctx.fill()
      ctx.strokeStyle = 'rgba(29, 29, 31, 0.52)'
      ctx.lineWidth = 1.5
      ctx.stroke()
      ctx.fillStyle = '#1D1D1F'
      ctx.fillText(label, cx, cy + 1)
    }
  }

  for (const [label, wz] of zAxes) {
    const [leftX, cy] = worldToCanvas(-PLAN_BOUNDS.halfW - 1.35, wz)
    const [rightX] = worldToCanvas(PLAN_BOUNDS.halfW + 1.35, wz)
    ctx.save()
    ctx.setLineDash([14, 7, 3, 7])
    ctx.strokeStyle = 'rgba(29, 29, 31, 0.18)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(leftX + 20, cy)
    ctx.lineTo(rightX - 20, cy)
    ctx.stroke()
    ctx.restore()

    for (const cx of [leftX, rightX]) {
      ctx.beginPath()
      ctx.arc(cx, cy, 17, 0, Math.PI * 2)
      ctx.fillStyle = '#EFEBE2'
      ctx.fill()
      ctx.strokeStyle = 'rgba(29, 29, 31, 0.52)'
      ctx.lineWidth = 1.5
      ctx.stroke()
      ctx.fillStyle = '#1D1D1F'
      ctx.fillText(label, cx, cy + 1)
    }
  }

  // 4. 外围尺寸链：13,600 mm（北）与 9,200 mm（东）
  const drawDimLine = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    text: string,
    vertical = false,
  ) => {
    const [p1x, p1y] = worldToCanvas(ax, az)
    const [p2x, p2y] = worldToCanvas(bx, bz)
    ctx.strokeStyle = 'rgba(29, 29, 31, 0.45)'
    ctx.lineWidth = 1.3
    ctx.beginPath()
    ctx.moveTo(p1x, p1y)
    ctx.lineTo(p2x, p2y)
    ctx.stroke()
    // 45° 建筑短斜杠端点
    for (const [px, py] of [
      [p1x, p1y],
      [p2x, p2y],
    ]) {
      ctx.beginPath()
      ctx.moveTo(px - 6, py + 6)
      ctx.lineTo(px + 6, py - 6)
      ctx.stroke()
    }
    ctx.save()
    const mx = (p1x + p2x) * 0.5
    const my = (p1y + p2y) * 0.5
    ctx.translate(mx, my)
    if (vertical) ctx.rotate(-Math.PI / 2)
    ctx.fillStyle = '#EFEBE2'
    ctx.fillRect(-58, -11, 116, 22)
    ctx.fillStyle = 'rgba(29, 29, 31, 0.74)'
    ctx.font = '600 15px ui-monospace, SFMono-Regular, Menlo, monospace'
    ctx.fillText(text, 0, 1)
    ctx.restore()
  }

  drawDimLine(-6.8, -5.22, 6.8, -5.22, '13,600 mm')
  drawDimLine(7.48, -4.6, 7.48, 4.6, '9,200 mm', true)

  // 5. 右上角精致建筑指北针
  const [nx, ny] = worldToCanvas(8.35, -5.55)
  ctx.save()
  ctx.translate(nx, ny)
  ctx.strokeStyle = 'rgba(29, 29, 31, 0.55)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.arc(0, 0, 26, 0, Math.PI * 2)
  ctx.stroke()
  // 北向朱红实心箭尖
  ctx.beginPath()
  ctx.moveTo(0, -24)
  ctx.lineTo(7, 2)
  ctx.lineTo(0, -4)
  ctx.closePath()
  ctx.fillStyle = '#B8452A'
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(0, -24)
  ctx.lineTo(-7, 2)
  ctx.lineTo(0, -4)
  ctx.closePath()
  ctx.fillStyle = '#1D1D1F'
  ctx.fill()
  ctx.font = '700 14px ui-monospace, SFMono-Regular, Menlo, monospace'
  ctx.fillStyle = '#B8452A'
  ctx.fillText('N', 0, -37)
  ctx.restore()

  ctx.restore()
}

/** 构造规范建筑 CAD 2D 平面图贴图 */
export function createCleanCadTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = TEX_W
  canvas.height = TEX_H
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  fillDraftingPaper(ctx, '#EFEBE2', 20261)
  drawArchitecturalFrame(ctx)

  // 1. 房间柔和底色分区（厨卫极淡湿区灰、起居暖白纸面）
  for (const rm of RESIDENCE_ROOMS) {
    const [x0, y0] = worldToCanvas(rm.rect[0], rm.rect[1])
    const [x1, y1] = worldToCanvas(rm.rect[2], rm.rect[3])
    ctx.fillStyle = rm.wet ? 'rgba(29, 29, 31, 0.045)' : 'rgba(255, 253, 248, 0.55)'
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0)
    if (rm.wet) {
      // 湿区 400mm 细格砖线
      ctx.save()
      ctx.strokeStyle = 'rgba(29, 29, 31, 0.055)'
      ctx.lineWidth = 0.8
      const step = metersToPxX(0.45)
      for (let gx = x0; gx <= x1; gx += step) {
        ctx.beginPath()
        ctx.moveTo(gx, y0)
        ctx.lineTo(gx, y1)
        ctx.stroke()
      }
      for (let gy = y0; gy <= y1; gy += step) {
        ctx.beginPath()
        ctx.moveTo(x0, gy)
        ctx.lineTo(x1, gy)
        ctx.stroke()
      }
      ctx.restore()
    }
  }

  // 2. 建筑家具 CAD 细线轮廓
  for (const f of ARCHITECTURAL_FURNITURE) {
    const [cx, cy] = worldToCanvas(f.x, f.z)
    const pw = metersToPxX(f.w)
    const pd = metersToPxZ(f.d)
    ctx.save()
    ctx.fillStyle = f.kind === 'rug' ? 'rgba(29, 29, 31, 0.03)' : 'rgba(255, 254, 250, 0.82)'
    ctx.strokeStyle = f.kind === 'rug' ? 'rgba(29, 29, 31, 0.18)' : 'rgba(29, 29, 31, 0.42)'
    ctx.lineWidth = f.kind === 'rug' ? 1 : 1.5
    if (f.kind === 'rug') ctx.setLineDash([6, 4])
    ctx.fillRect(cx - pw * 0.5, cy - pd * 0.5, pw, pd)
    ctx.strokeRect(cx - pw * 0.5, cy - pd * 0.5, pw, pd)
    // 床品枕头与被线细节
    if (f.kind === 'bed' && f.d > 1.5) {
      ctx.strokeStyle = 'rgba(29, 29, 31, 0.25)'
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.moveTo(cx - pw * 0.46, cy - pd * 0.18)
      ctx.lineTo(cx + pw * 0.46, cy - pd * 0.18)
      ctx.stroke()
      ctx.strokeRect(cx - pw * 0.4, cy - pd * 0.42, pw * 0.34, pd * 0.18)
      ctx.strokeRect(cx + pw * 0.06, cy - pd * 0.42, pw * 0.34, pd * 0.18)
    }
    ctx.restore()
  }

  // 3. 门扇 90° 建筑开启弧线
  const drawDoorSwing = (
    hx: number,
    hz: number,
    radiusM: number,
    startAngle: number,
    endAngle: number,
  ) => {
    const [cx, cy] = worldToCanvas(hx, hz)
    const r = metersToPxX(radiusM)
    ctx.save()
    ctx.strokeStyle = 'rgba(29, 29, 31, 0.42)'
    ctx.lineWidth = 1.4
    ctx.setLineDash([5, 4])
    ctx.beginPath()
    ctx.arc(cx, cy, r, startAngle, endAngle)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.lineWidth = 2.2
    ctx.strokeStyle = '#1D1D1F'
    ctx.beginPath()
    ctx.moveTo(cx, cy)
    ctx.lineTo(cx + Math.cos(endAngle) * r, cy + Math.sin(endAngle) * r)
    ctx.stroke()
    ctx.restore()
  }
  // 入户门（西墙）
  drawDoorSwing(-6.7, -1.2, 0.95, 0, Math.PI * 0.5)
  // 主卫门
  drawDoorSwing(1.72, -1.6, 0.82, -Math.PI * 0.5, 0)
  // 次卧门
  drawDoorSwing(2.8, -0.9, 0.85, 0, Math.PI * 0.5)

  // 4. 窗洞双线玻璃符号
  for (const win of ARCHITECTURAL_WINDOWS) {
    const [x1, y1] = worldToCanvas(win.x1, win.z1)
    const [x2, y2] = worldToCanvas(win.x2, win.z2)
    const isHoriz = Math.abs(y1 - y2) < 4
    ctx.save()
    ctx.strokeStyle = '#1D1D1F'
    ctx.fillStyle = '#E6ECEE'
    if (isHoriz) {
      const h = metersToPxZ(0.2)
      ctx.fillRect(Math.min(x1, x2), y1 - h * 0.5, Math.abs(x2 - x1), h)
      ctx.lineWidth = 1.6
      ctx.strokeRect(Math.min(x1, x2), y1 - h * 0.5, Math.abs(x2 - x1), h)
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.stroke()
    } else {
      const w = metersToPxX(0.2)
      ctx.fillRect(x1 - w * 0.5, Math.min(y1, y2), w, Math.abs(y2 - y1))
      ctx.lineWidth = 1.6
      ctx.strokeRect(x1 - w * 0.5, Math.min(y1, y2), w, Math.abs(y2 - y1))
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.stroke()
    }
    ctx.restore()
  }

  // 5. 承重外墙与室内隔墙（深炭黑实心建筑剖切填充）
  for (const w of ARCHITECTURAL_WALLS) {
    if (w.height < 1.2) continue // 窗台矮墙在 2D 平面图由窗洞玻璃表示
    const [x1, y1] = worldToCanvas(w.x1, w.z1)
    const [x2, y2] = worldToCanvas(w.x2, w.z2)
    const thickPx = metersToPxX(w.thickness)
    const dx = x2 - x1
    const dy = y2 - y1
    const len = Math.hypot(dx, dy)
    if (len < 1) continue
    ctx.save()
    ctx.translate((x1 + x2) * 0.5, (y1 + y2) * 0.5)
    ctx.rotate(Math.atan2(dy, dx))
    ctx.fillStyle = w.exterior ? '#1D1D1F' : '#3A3A3D'
    ctx.fillRect(-len * 0.5 - thickPx * 0.35, -thickPx * 0.5, len + thickPx * 0.7, thickPx)
    ctx.restore()
  }

  // 6. 房间名称与面积标注（建筑字号 + 英文副标）
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const rm of RESIDENCE_ROOMS) {
    const [cx, cy] = worldToCanvas(rm.center[0], rm.center[1])
    ctx.fillStyle = 'rgba(29, 29, 31, 0.86)'
    ctx.font = '600 22px "PingFang SC", "Noto Sans SC", system-ui, sans-serif'
    ctx.fillText(rm.name, cx, cy - 10)
    ctx.fillStyle = 'rgba(29, 29, 31, 0.48)'
    ctx.font = '500 13px ui-monospace, SFMono-Regular, Menlo, monospace'
    ctx.fillText(`${rm.enName} · ${rm.areaSqm}m²`, cx, cy + 14)
  }
  ctx.restore()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

/**
 * 构造「原始杂乱手机拍图 / 歪斜手绘草图」贴图（用于 Stage 01 & Stage 02 扫描前态）：
 * 带轻微透视倾斜、抖动铅笔双线、手写批注、折痕阴影与杂乱红蓝标记。
 */
export function createMessySketchTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = TEX_W
  canvas.height = TEX_H
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  // 略泛黄的翻拍纸面与边角暗角
  fillDraftingPaper(ctx, '#E5DFD0', 98321)
  const vignette = ctx.createRadialGradient(
    TEX_W * 0.52,
    TEX_H * 0.48,
    TEX_W * 0.22,
    TEX_W * 0.5,
    TEX_H * 0.5,
    TEX_W * 0.65,
  )
  vignette.addColorStop(0, 'rgba(255, 255, 255, 0.04)')
  vignette.addColorStop(1, 'rgba(65, 55, 42, 0.24)')
  ctx.fillStyle = vignette
  ctx.fillRect(0, 0, TEX_W, TEX_H)

  // 纸张折痕线
  ctx.strokeStyle = 'rgba(92, 82, 68, 0.16)'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(TEX_W * 0.48, 0)
  ctx.lineTo(TEX_W * 0.51, TEX_H)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(0, TEX_H * 0.52)
  ctx.lineTo(TEX_W, TEX_H * 0.49)
  ctx.stroke()

  const rand = seededRand(40499)

  // 整体施加真实手机翻拍时的 2.6° 歪斜与微偏移
  ctx.save()
  ctx.translate(TEX_W * 0.5, TEX_H * 0.5)
  ctx.rotate(0.044)
  ctx.translate(-TEX_W * 0.5 + 18, -TEX_H * 0.5 - 12)

  // 杂乱 CAD 辅助底线、残留水印与重叠网格
  ctx.strokeStyle = 'rgba(48, 72, 118, 0.14)'
  ctx.lineWidth = 1.2
  for (let i = 0; i < 38; i++) {
    const x = 140 + rand() * (TEX_W - 280)
    const y = 120 + rand() * (TEX_H - 240)
    const len = 120 + rand() * 340
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + (rand() > 0.5 ? len : 0), y + (rand() > 0.5 ? 0 : len * 0.6))
    ctx.stroke()
  }

  // 粗糙手绘抖动双线墙体（故意带笔触过冲与粗细不均）
  const drawSketchLine = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string,
    width: number,
  ) => {
    for (let pass = 0; pass < 3; pass++) {
      const ox1 = (rand() - 0.5) * 10
      const oy1 = (rand() - 0.5) * 10
      const ox2 = (rand() - 0.5) * 10
      const oy2 = (rand() - 0.5) * 10
      ctx.strokeStyle = color
      ctx.lineWidth = width * (0.75 + rand() * 0.55)
      ctx.beginPath()
      ctx.moveTo(x1 + ox1, y1 + oy1)
      ctx.lineTo(x2 + ox2, y2 + oy2)
      ctx.stroke()
    }
  }

  for (const w of ARCHITECTURAL_WALLS) {
    if (w.height < 1.2) continue
    const [x1, y1] = worldToCanvas(w.x1, w.z1)
    const [x2, y2] = worldToCanvas(w.x2, w.z2)
    drawSketchLine(x1, y1, x2, y2, 'rgba(38, 36, 33, 0.72)', w.exterior ? 10 : 6)
  }

  // 凌乱家具涂鸦与错位家具框
  for (const f of ARCHITECTURAL_FURNITURE) {
    const [cx, cy] = worldToCanvas(f.x, f.z)
    const pw = metersToPxX(f.w)
    const pd = metersToPxZ(f.d)
    ctx.save()
    ctx.translate(cx + (rand() - 0.5) * 16, cy + (rand() - 0.5) * 16)
    ctx.rotate((rand() - 0.5) * 0.08)
    ctx.strokeStyle = 'rgba(72, 66, 58, 0.42)'
    ctx.lineWidth = 2
    ctx.strokeRect(-pw * 0.5, -pd * 0.5, pw, pd)
    // 交叉涂鸦线
    ctx.beginPath()
    ctx.moveTo(-pw * 0.4, -pd * 0.4)
    ctx.lineTo(pw * 0.4, pd * 0.4)
    ctx.stroke()
    ctx.restore()
  }

  // 原始物业/微信群常见杂乱红蓝手写标注与红圈
  const messyNotes: ReadonlyArray<readonly [number, number, string, string]> = [
    [-4.1, 2.2, '客厅? 约26平 (无主灯?)', 'rgba(184, 69, 42, 0.75)'],
    [2.9, 2.0, '主卧 飘窗改落地??', 'rgba(37, 99, 165, 0.72)'],
    [-5.0, -3.1, '厨房 3.4x3.0 烟道待核', 'rgba(184, 69, 42, 0.72)'],
    [-1.5, -2.2, '餐厅 弱电箱放这?', 'rgba(37, 99, 165, 0.72)'],
    [4.7, -2.2, '次卧/书房 暂定', 'rgba(68, 64, 60, 0.72)'],
    [-5.1, -0.7, '入户门 950?', 'rgba(184, 69, 42, 0.75)'],
  ]
  for (const [wx, wz, note, col] of messyNotes) {
    const [cx, cy] = worldToCanvas(wx, wz)
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate((rand() - 0.5) * 0.14)
    ctx.font = '600 22px "PingFang SC", system-ui, sans-serif'
    ctx.fillStyle = col
    ctx.textAlign = 'center'
    ctx.fillText(note, 0, 0)
    // 手画红蓝圈
    ctx.strokeStyle = col
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.ellipse(0, -4, 96, 28, (rand() - 0.5) * 0.15, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  // 倾斜水印“仅供参考 / 物业原图翻拍”
  ctx.save()
  ctx.translate(TEX_W * 0.5, TEX_H * 0.5)
  ctx.rotate(-0.34)
  ctx.font = '700 62px "PingFang SC", system-ui, sans-serif'
  ctx.fillStyle = 'rgba(29, 29, 31, 0.06)'
  ctx.textAlign = 'center'
  ctx.fillText('原始翻拍草图 · 比例未校准', 0, 0)
  ctx.restore()

  ctx.restore()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

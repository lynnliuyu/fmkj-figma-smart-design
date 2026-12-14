'use client'

import {
  WIRING_ROUTE_MODES,
  WIRING_SYSTEM_META,
  type ComputedWiringLayout,
  type WiringScene,
} from '@/lib/wiring-planner'

async function toDataUrl(src: string): Promise<string | null> {
  if (src.startsWith('data:')) return src
  try {
    const res = await fetch(src)
    if (!res.ok) return null
    const blob = await res.blob()
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(String(reader.result || ''))
      reader.onerror = () => reject(new Error('图片读取失败'))
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('导出图渲染失败'))
    img.src = src
  })
}

/**
 * 纯前端 2× 高清 PNG 离线导出（零后端上传）：
 * - 克隆当前矢量 SVG 并剔除编辑期拖拽手柄与选中灰化；
 * - 内联同源/本地上传底图，避免污染 Canvas；
 * - 在底部合成极简 Apple/建筑图纸图例与实时工程量汇总栏。
 */
export async function exportWiringPng(opts: {
  svgEl: SVGSVGElement
  scene: WiringScene
  layout: ComputedWiringLayout
}): Promise<void> {
  const { svgEl, scene, layout } = opts
  const clone = svgEl.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.setAttribute('width', String(scene.width))
  clone.setAttribute('height', String(scene.height))

  // 移除交互拖拽手柄
  for (const el of clone.querySelectorAll('[data-export-exclude="true"]')) {
    el.remove()
  }

  // 内联外链底图，保证 SVG 转 Blob 渲染到 Canvas 时完整显示
  const images = [...clone.querySelectorAll('image')]
  for (const imgEl of images) {
    const href = imgEl.getAttribute('href') || imgEl.getAttribute('xlink:href')
    if (href && !href.startsWith('data:')) {
      const inlined = await toDataUrl(href)
      if (inlined) imgEl.setAttribute('href', inlined)
    }
  }

  const serialized = new XMLSerializer().serializeToString(clone)
  const svgBlob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' })
  const svgUrl = URL.createObjectURL(svgBlob)

  try {
    const img = await loadImage(svgUrl)
    const scale = 2
    const footerH = 112
    const pad = 28
    const outW = (scene.width + pad * 2) * scale
    const outH = (scene.height + pad * 2 + footerH) * scale

    const canvas = document.createElement('canvas')
    canvas.width = outW
    canvas.height = outH
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('浏览器不支持 Canvas 导出')

    ctx.scale(scale, scale)
    // 纯白画纸底
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, scene.width + pad * 2, scene.height + pad * 2 + footerH)

    // 绘制高清矢量布管图
    ctx.drawImage(img, pad, pad, scene.width, scene.height)

    // 底部极简工程图签与工程量汇总条
    const fy = pad + scene.height + 16
    ctx.strokeStyle = '#E5E7EB'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(pad, fy)
    ctx.lineTo(pad + scene.width, fy)
    ctx.stroke()

    const modeMeta = WIRING_ROUTE_MODES.find((m) => m.value === layout.mode)!
    const est = layout.estimate
    const fontFamily =
      "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif"

    // 左：标题 + 工艺 + 图例
    ctx.fillStyle = '#111827'
    ctx.font = `600 17px ${fontFamily}`
    ctx.fillText(scene.title, pad, fy + 30)

    ctx.fillStyle = '#6B7280'
    ctx.font = `400 12px ${fontFamily}`
    const today = new Date().toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })
    ctx.fillText(
      `工艺模式：${modeMeta.label}（${modeMeta.badge}） · 比例尺 ${scene.mmPerPx.toFixed(1)} mm/px · ${today}`,
      pad,
      fy + 52,
    )

    // 图例圆点
    const legendItems: [string, string][] = [
      [WIRING_SYSTEM_META.strong.color, `强电红管（${est.strongBoxCount}盒）`],
      [WIRING_SYSTEM_META.weak.color, `弱电蓝管（${est.weakBoxCount}盒）`],
      ...(est.waterPointCount > 0
        ? [
            [WIRING_SYSTEM_META.water.color, `给水冷热（${est.waterPointCount}点）`] as [
              string,
              string,
            ],
          ]
        : []),
    ]
    let lx = pad
    for (const [color, text] of legendItems) {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(lx + 5, fy + 74, 4.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#374151'
      ctx.font = `500 12px ${fontFamily}`
      ctx.fillText(text, lx + 15, fy + 78)
      lx += ctx.measureText(text).width + 32
    }

    // 右：四项等宽核心工程量汇总
    const kpis: [string, string][] = [
      ['强电 PVC 管', `${est.strongPipeMeters.toFixed(1)} m`],
      ['弱电 PVC 管', `${est.weakPipeMeters.toFixed(1)} m`],
      ['预估穿线', `${(est.strongWireMeters + est.weakWireMeters).toFixed(0)} m`],
      ['强/弱底盒', `${est.strongBoxCount + est.weakBoxCount} 个`],
    ]
    const colW = 104
    const startX = pad + scene.width - colW * kpis.length
    kpis.forEach(([label, val], idx) => {
      const x = startX + idx * colW
      ctx.fillStyle = '#6B7280'
      ctx.font = `400 11px ${fontFamily}`
      ctx.fillText(label, x, fy + 32)
      ctx.fillStyle = '#111827'
      ctx.font = `600 18px ui-monospace, SFMono-Regular, Menlo, monospace`
      ctx.fillText(val, x, fy + 58)
    })

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png'),
    )
    if (!pngBlob) throw new Error('PNG 生成失败')

    const downloadUrl = URL.createObjectURL(pngBlob)
    const a = document.createElement('a')
    a.href = downloadUrl
    a.download = `水电布线图-${scene.title.replace(/[^\u4e00-\u9fa5A-Za-z0-9_-]+/g, '-')}-${layout.mode}.png`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 5000)
  } finally {
    URL.revokeObjectURL(svgUrl)
  }
}

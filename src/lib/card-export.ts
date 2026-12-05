'use client'

import { CARD_EXPORT_SCALE, CARD_H, CARD_W, pngWithDpi } from './business-card'

function imageDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('无法读取图片'))
    reader.readAsDataURL(blob)
  })
}

export async function readCardUpload(file: File): Promise<string> {
  if (
    !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
    file.size > 8 * 1024 * 1024
  ) {
    throw new Error('请选择 8 MB 内的 PNG、JPG 或 WebP 图片')
  }
  const src = await imageDataUrl(file)
  const image = new Image()
  image.src = src
  await image.decode().catch(() => {
    throw new Error('图片无法打开，请换一张试试')
  })
  return src
}

/**
 * 冻结当前内容，让异步加载图片期间的编辑留在下一次导出。
 *
 * 克隆节点必须挂到 `document.body`（而不是原节点旁边）：原节点现在位于 portal 到
 * body 的离屏画布里，但它**也可能**被别的页面复用到带 transform/container 的容器里，
 * 那会让 fixed 定位的克隆舞台换个包含块、跑到视口里闪一下（#295）。body 是唯一
 * 不受祖先影响的选择。
 */
export async function snapshotCard(nodes: HTMLElement[]) {
  const stage = document.createElement('section')
  stage.className = 'pointer-events-none fixed top-0 left-0 -translate-x-[200%] -translate-y-[200%]'
  stage.setAttribute('aria-hidden', 'true')
  const copies = nodes.map((node) => node.cloneNode(true) as HTMLElement)
  stage.append(...copies)
  document.body.append(stage)

  try {
    const images = [...stage.querySelectorAll('img')]
    const urls = new Map<string, Promise<string>>()
    await Promise.all([
      document.fonts.ready,
      ...images.map(async (image) => {
        const src = image.src
        if (!src.startsWith('data:')) {
          let inline = urls.get(src)
          if (!inline) {
            inline = fetch(src).then((res) => {
              if (!res.ok) throw new Error('图片请求失败')
              return res.blob().then(imageDataUrl)
            })
            urls.set(src, inline)
          }
          image.src = await inline.catch(() => {
            throw new Error(`无法加载名片${imageLabel(image)}，请检查图片或改用本地上传`)
          })
        }
        await image.decode().catch(() => {
          throw new Error(`无法解码名片${imageLabel(image)}，请替换图片`)
        })
      }),
    ])
    return { nodes: copies, dispose: () => stage.remove() }
  } catch (error) {
    stage.remove()
    throw error
  }
}

function imageLabel(image: HTMLImageElement) {
  return image.dataset.cardImage === 'wechatQr'
    ? '二维码'
    : image.dataset.cardImage === 'avatar'
      ? '头像'
      : ' Logo'
}

async function render(node: HTMLElement, pixelRatio: number): Promise<string> {
  const { toPng } = await import('html-to-image')
  const url = await toPng(node, { pixelRatio, width: CARD_W, height: CARD_H })
  if (!url.startsWith('data:image/png')) throw new Error('生成名片失败，请重试')
  return url
}

export async function renderCardPng(node: HTMLElement): Promise<Uint8Array> {
  const url = await render(node, CARD_EXPORT_SCALE)
  const bytes = Uint8Array.from(atob(url.split(',')[1] ?? ''), (c) => c.charCodeAt(0))
  return pngWithDpi(bytes)
}

export function renderCardTexture(node: HTMLElement): Promise<string> {
  return render(node, 1)
}

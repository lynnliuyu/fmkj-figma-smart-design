// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { hasVisibleOverlay, isOverlayElementVisible } from './visible-overlay'

function stubNonZeroRect(el: Element, width = 240, height = 160) {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      width,
      height,
      top: 10,
      left: 10,
      right: 10 + width,
      bottom: 10 + height,
      x: 10,
      y: 10,
      toJSON: () => ({}),
    }),
  })
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('visible-overlay', () => {
  it('忽略隐藏、未打开及零尺寸的 dialog / menu 节点', () => {
    const closedDialog = document.createElement('dialog')
    closedDialog.setAttribute('role', 'dialog')
    stubNonZeroRect(closedDialog)

    const hiddenMenu = document.createElement('div')
    hiddenMenu.setAttribute('role', 'menu')
    hiddenMenu.setAttribute('hidden', '')
    stubNonZeroRect(hiddenMenu)

    const inertDialog = document.createElement('div')
    inertDialog.setAttribute('role', 'dialog')
    inertDialog.setAttribute('inert', '')
    stubNonZeroRect(inertDialog)

    const ariaHiddenMenu = document.createElement('div')
    ariaHiddenMenu.setAttribute('role', 'menu')
    ariaHiddenMenu.setAttribute('aria-hidden', 'true')
    stubNonZeroRect(ariaHiddenMenu)

    const displayNoneMenu = document.createElement('div')
    displayNoneMenu.setAttribute('role', 'menu')
    displayNoneMenu.style.display = 'none'
    stubNonZeroRect(displayNoneMenu)

    const visibilityHiddenDialog = document.createElement('div')
    visibilityHiddenDialog.setAttribute('role', 'dialog')
    visibilityHiddenDialog.style.visibility = 'hidden'
    stubNonZeroRect(visibilityHiddenDialog)

    const opacityZeroMenu = document.createElement('div')
    opacityZeroMenu.setAttribute('role', 'menu')
    opacityZeroMenu.style.opacity = '0'
    opacityZeroMenu.style.pointerEvents = 'none'
    stubNonZeroRect(opacityZeroMenu)

    const zeroRectMenu = document.createElement('div')
    zeroRectMenu.setAttribute('role', 'menu')
    stubNonZeroRect(zeroRectMenu, 0, 0)

    document.body.append(
      closedDialog,
      hiddenMenu,
      inertDialog,
      ariaHiddenMenu,
      displayNoneMenu,
      visibilityHiddenDialog,
      opacityZeroMenu,
      zeroRectMenu,
    )

    expect(hasVisibleOverlay()).toBe(false)
  })

  it('在父级隐藏或未连接文档时返回 false', () => {
    const parent = document.createElement('div')
    parent.style.display = 'none'
    const menu = document.createElement('div')
    menu.setAttribute('role', 'menu')
    stubNonZeroRect(menu)
    parent.appendChild(menu)
    document.body.appendChild(parent)

    expect(isOverlayElementVisible(menu)).toBe(false)
    expect(hasVisibleOverlay()).toBe(false)

    const detached = document.createElement('div')
    detached.setAttribute('role', 'dialog')
    stubNonZeroRect(detached)
    expect(isOverlayElementVisible(detached)).toBe(false)
  })

  it('在存在真正打开且包围盒非零的 dialog 或 menu 时返回 true', () => {
    const closedPopoverMenu = document.createElement('div')
    closedPopoverMenu.setAttribute('role', 'menu')
    closedPopoverMenu.style.display = 'none'
    stubNonZeroRect(closedPopoverMenu)

    const openDialog = document.createElement('dialog')
    openDialog.setAttribute('open', '')
    openDialog.setAttribute('role', 'dialog')
    stubNonZeroRect(openDialog, 360, 220)

    document.body.append(closedPopoverMenu, openDialog)
    expect(isOverlayElementVisible(closedPopoverMenu)).toBe(false)
    expect(isOverlayElementVisible(openDialog)).toBe(true)
    expect(hasVisibleOverlay()).toBe(true)
    expect(hasVisibleOverlay(document, '[role="menu"]')).toBe(false)
  })

  it('打开渐显首帧（opacity: 0 但可交互、包围盒非零）的菜单也视为可见浮层', () => {
    const enteringWrapper = document.createElement('div')
    enteringWrapper.style.opacity = '0'
    const menu = document.createElement('div')
    menu.setAttribute('role', 'menu')
    stubNonZeroRect(menu, 220, 180)
    enteringWrapper.appendChild(menu)
    document.body.appendChild(enteringWrapper)

    expect(isOverlayElementVisible(menu)).toBe(true)
    expect(hasVisibleOverlay()).toBe(true)
  })
})

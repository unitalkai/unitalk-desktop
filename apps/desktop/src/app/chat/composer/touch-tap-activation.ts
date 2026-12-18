import type { MouseEvent as ReactMouseEvent, TouchEvent as ReactTouchEvent } from 'react'

import { isStillTap, stillAt, type TapStart } from './touch-tap'

const INTERACTIVE_SELECTOR =
  'button, [role="button"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="switch"]'
const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])'
const MENU_SELECTOR = '[role="menu"]'
const COMPOSER_ROOT_SELECTOR = '[data-slot="composer-root"]'
const SUPPRESS_CLICK_MS = 700

interface BeganTap extends TapStart {
  target: Element
}

interface HandledTap {
  action: Element
  at: number
}

function isDisabled(element: Element): boolean {
  return element.matches('[disabled], [aria-disabled="true"], [data-disabled]')
}

/** The control a touch tap should activate inside the composer or one of its portalled menus. */
function actionableTarget(target: Element): HTMLElement | null {
  const menu = target.closest(MENU_SELECTOR)

  if (menu) {
    const item = target.closest(INTERACTIVE_SELECTOR)

    if (!item || !menu.contains(item) || isDisabled(item)) {
      return null
    }

    return item as HTMLElement
  }

  const composer = target.closest(COMPOSER_ROOT_SELECTOR)

  if (!composer) {
    return null
  }

  const control = target.closest(INTERACTIVE_SELECTOR)

  if (!control || !composer.contains(control) || isDisabled(control)) {
    return null
  }

  return control as HTMLElement
}

/**
 * Activate composer controls and menu rows from touchend on a touch browser host.
 *
 * iPhone Safari drops the first tap's synthetic click in the prompt (the editor already has
 * the same workaround in touch-text-entry.ts). Buttons and menu items act on click, so their
 * first tap only focuses/hovers. Handling the still tap at touchend, cancelling the browser's
 * follow-up click, makes it land once. Radix triggers still open on pointerdown and ignore a
 * follow-up click, so activating them here is a no-op that only suppresses the synthetic click.
 * React portals keep composer menus in this subtree, so the handlers on the composer root
 * receive their touches too.
 */
export function touchTapActivationHandlers() {
  let start: BeganTap | null = null
  let handled: HandledTap | null = null

  const clearStart = () => {
    start = null
  }

  return {
    // A browser that still delivers click after the touchend activation must not run the action
    // twice. The synthetic click we dispatch below fires before `handled` is armed; anything
    // after it for the same control is the native duplicate.
    onClickCapture(event: ReactMouseEvent<HTMLElement>) {
      const previous = handled
      handled = null

      if (!previous || Date.now() - previous.at > SUPPRESS_CLICK_MS) {
        return
      }

      const target = event.target

      if (target instanceof Node && previous.action.contains(target)) {
        event.preventDefault()
        event.stopPropagation()
      }
    },
    onTouchCancel: clearStart,
    onTouchEnd(event: ReactTouchEvent<HTMLElement>) {
      const touch = event.changedTouches[0]
      const began = start
      start = null

      if (!began || !touch || event.touches.length > 0 || !began.target.isConnected) {
        return
      }

      if (!isStillTap(began, touch, event.timeStamp) || began.target.closest(EDITABLE_SELECTOR)) {
        return
      }

      const action = actionableTarget(began.target)

      if (!action || !action.isConnected) {
        return
      }

      event.preventDefault()
      action.click()
      handled = { action, at: Date.now() }
    },
    onTouchMove(event: ReactTouchEvent<HTMLElement>) {
      if (!start) {
        return
      }

      const touch = event.touches.length === 1 ? event.touches[0] : undefined

      if (!touch || !stillAt(start, touch)) {
        start = null
      }
    },
    onTouchStart(event: ReactTouchEvent<HTMLElement>) {
      handled = null
      const touch = event.touches.length === 1 ? event.touches[0] : undefined
      const target = event.target instanceof Element ? event.target : null
      start = touch && target ? { at: event.timeStamp, target, x: touch.clientX, y: touch.clientY } : null
    }
  }
}

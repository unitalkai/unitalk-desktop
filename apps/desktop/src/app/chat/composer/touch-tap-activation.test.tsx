// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createPortal } from 'react-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { touchTapActivationHandlers } from './touch-tap-activation'

afterEach(cleanup)

const point = (x: number, y: number) => ({ clientX: x, clientY: y, identifier: 0 })

function tap(element: Element, from: [number, number] = [10, 10], to: [number, number] = from, via?: [number, number]) {
  fireEvent.touchStart(element, { touches: [point(...from)], changedTouches: [point(...from)] })

  if (via) {
    fireEvent.touchMove(element, { touches: [point(...via)], changedTouches: [point(...via)] })
  }

  return fireEvent.touchEnd(element, { touches: [], changedTouches: [point(...to)] })
}

function ActivationHarness({ children }: { children: React.ReactNode }) {
  return (
    <div data-slot="composer-root" {...touchTapActivationHandlers()}>
      {children}
    </div>
  )
}

describe('composer touch tap activation', () => {
  it('activates an ordinary composer button on one still tap and ignores a late click', () => {
    const onClick = vi.fn()

    render(
      <ActivationHarness>
        <button onClick={onClick} type="button">
          Dictate
        </button>
      </ActivationHarness>
    )

    const button = screen.getByRole('button', { name: 'Dictate' })
    expect(tap(button)).toBe(false)
    expect(onClick).toHaveBeenCalledTimes(1)

    // The browser delivering its own click after touchend must not run the action a second time.
    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('activates a menu row (including a portalled composer menu) on one tap', () => {
    const onSelect = vi.fn()

    render(
      <ActivationHarness>
        {createPortal(
          <div role="menu">
            <div onClick={onSelect} role="menuitem">
              Model A
            </div>
          </div>,
          window.document.body
        )}
      </ActivationHarness>
    )

    const row = screen.getByRole('menuitem', { name: 'Model A' })
    expect(tap(row)).toBe(false)
    expect(onSelect).toHaveBeenCalledTimes(1)

    fireEvent.click(row)
    expect(onSelect).toHaveBeenCalledTimes(1)
  })

  it('clicking a nested favorite/switch control acts on that control, not its menu row', () => {
    const onRow = vi.fn()
    const onStar = vi.fn()

    render(
      <ActivationHarness>
        <div role="menu">
          <div onClick={onRow} role="menuitem">
            <button
              onClick={event => {
                event.stopPropagation()
                onStar()
              }}
              type="button"
            >
              Favorite
            </button>
          </div>
        </div>
      </ActivationHarness>
    )

    tap(screen.getByRole('button', { name: 'Favorite' }))
    expect(onStar).toHaveBeenCalledTimes(1)
    expect(onRow).not.toHaveBeenCalled()
  })

  it('activates a menu trigger on the same still tap without waiting for a native click', () => {
    const onClick = vi.fn()

    render(
      <ActivationHarness>
        <button aria-haspopup="menu" data-state="open" onClick={onClick} type="button">
          Model
        </button>
      </ActivationHarness>
    )

    const trigger = screen.getByRole('button', { name: 'Model' })
    expect(tap(trigger)).toBe(false)
    expect(onClick).toHaveBeenCalledTimes(1)

    fireEvent.click(trigger)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('does not activate disabled controls', () => {
    const onClick = vi.fn()

    render(
      <ActivationHarness>
        <div role="menu">
          <div aria-disabled="true" data-disabled="" onClick={onClick} role="menuitem">
            Unavailable
          </div>
        </div>
      </ActivationHarness>
    )

    expect(tap(screen.getByRole('menuitem', { name: 'Unavailable' }))).toBe(true)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('ignores editor taps, scrolls, long presses and multi-finger gestures', () => {
    const onClick = vi.fn()

    render(
      <ActivationHarness>
        <button onClick={onClick} type="button">
          Dictate
        </button>
        <div contentEditable data-testid="editor" role="textbox" suppressContentEditableWarning />
      </ActivationHarness>
    )

    const button = screen.getByRole('button', { name: 'Dictate' })
    const editor = screen.getByTestId('editor')

    // Editor taps belong to selection/caret focus, never to control activation.
    tap(editor)
    expect(onClick).not.toHaveBeenCalled()

    // A swipe, a long press and a second finger all cancel the tap.
    fireEvent.touchStart(button, { touches: [point(10, 10)], changedTouches: [point(10, 10)] })
    fireEvent.touchMove(button, { touches: [point(10, 80)], changedTouches: [point(10, 80)] })
    fireEvent.touchEnd(button, { touches: [], changedTouches: [point(10, 10)] })
    expect(onClick).not.toHaveBeenCalled()

    vi.useFakeTimers()

    try {
      fireEvent.touchStart(button, { touches: [point(10, 10)], changedTouches: [point(10, 10)] })
      vi.advanceTimersByTime(600)
      fireEvent.touchEnd(button, { touches: [], changedTouches: [point(10, 10)] })
      expect(onClick).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }

    const second = { clientX: 200, clientY: 200, identifier: 1 }
    fireEvent.touchStart(button, { touches: [point(10, 10)], changedTouches: [point(10, 10)] })
    fireEvent.touchMove(button, { touches: [point(11, 11), second], changedTouches: [point(11, 11)] })
    fireEvent.touchEnd(button, { touches: [], changedTouches: [point(11, 11)] })
    expect(onClick).not.toHaveBeenCalled()
  })

  it('leaves mouse clicks untouched', () => {
    const onClick = vi.fn()

    render(
      <ActivationHarness>
        <button onClick={onClick} type="button">
          Talk
        </button>
      </ActivationHarness>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Talk' }))
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})

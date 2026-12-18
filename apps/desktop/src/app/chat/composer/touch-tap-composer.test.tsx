// @vitest-environment jsdom
import { AssistantRuntimeProvider, useExternalStoreRuntime } from '@assistant-ui/react'
import type { ThreadMessageLike } from '@assistant-ui/react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { $touchPointer } from '@/lib/touch-interaction'
import { $shellChoice } from '@/store/shell-variant'

import type { ChatBarState } from './types'

import { ChatBar } from './index'

const state: ChatBarState = {
  model: { canSwitch: false, model: '', provider: '' },
  tools: { enabled: false, label: '' },
  voice: { enabled: true, active: false }
}

const point = (x: number, y: number) => ({ clientX: x, clientY: y, identifier: 0 })

function Harness() {
  const runtime = useExternalStoreRuntime({
    convertMessage: (message: ThreadMessageLike) => message,
    isRunning: false,
    messages: [] as ThreadMessageLike[],
    onNew: async () => {}
  })

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <MemoryRouter>
        <I18nProvider configClient={null} initialLocale="en">
          <ChatBar
            busy={false}
            disabled={false}
            gateway={null}
            onCancel={vi.fn()}
            onSubmit={vi.fn(async () => true)}
            sessionId="rt-touch-1"
            state={state}
          />
        </I18nProvider>
      </MemoryRouter>
    </AssistantRuntimeProvider>
  )
}

beforeEach(() => {
  window.document.documentElement.dataset.hermesDesktopHost = 'browser'
  $touchPointer.set(true)
  $shellChoice.set(true)
})

afterEach(() => {
  cleanup()
  $touchPointer.set(false)
  $shellChoice.set(null)
  delete window.document.documentElement.dataset.hermesDesktopHost
})

describe('composer touch tap wiring', () => {
  it('keeps a Radix menu open through its trigger tap and runs a portalled row on the first tap', async () => {
    render(<Harness />)

    const attach = screen.getByRole('button', { name: 'Add files or links' })
    const triggerTap = point(8, 8)

    // Radix opens on pointerdown; the touchend fallback must not toggle that open menu shut.
    fireEvent.pointerDown(attach, { button: 0, pointerType: 'touch' })
    fireEvent.touchStart(attach, { touches: [triggerTap], changedTouches: [triggerTap] })
    expect(fireEvent.touchEnd(attach, { touches: [], changedTouches: [triggerTap] })).toBe(false)

    const link = await screen.findByRole('menuitem', { name: 'Link' })
    const at = point(20, 20)

    fireEvent.touchStart(link, { touches: [at], changedTouches: [at] })
    expect(fireEvent.touchEnd(link, { touches: [], changedTouches: [at] })).toBe(false)

    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy())
  })
})

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { atom } from 'nanostores'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PRIMARY_SESSION_VIEW, SessionViewProvider } from '@/app/chat/session-view'
import { RootTooltipProvider } from '@/components/ui/tooltip'
import { I18nProvider } from '@/i18n'

import { ModelPill } from '../model-pill'
import { ReasoningPill } from '../reasoning-pill'
import type { ChatBarState } from '../types'

import { PortalPrimaryActions } from './portal-actions'
import { PortalAttachMenu } from './portal-attach-menu'
import { PortalMicButton } from './portal-mic-button'

function wrap(ui: React.ReactNode) {
  return render(
    <MemoryRouter>
      <I18nProvider configClient={null} initialLocale="en">
        <RootTooltipProvider>{ui}</RootTooltipProvider>
      </I18nProvider>
    </MemoryRouter>
  )
}

const model: ChatBarState['model'] = {
  canSwitch: true,
  model: 'gpt-6',
  modelMenuContent: <div>model menu</div>,
  provider: 'openai',
  reasoningMenuContent: <div>effort menu</div>,
  supportsReasoning: true
}

const attachProps = {
  advanced: false,
  disabled: false,
  onInsertText: vi.fn(),
  onOpenUrlDialog: vi.fn(),
  onPickFiles: vi.fn(),
  onPickFolders: vi.fn()
}

const primaryProps = {
  agentName: 'Hermes',
  busy: false,
  canSteer: false,
  canSubmit: true,
  cardWaiting: false,
  disabled: false,
  hasComposerPayload: false,
  onQueue: vi.fn(),
  onStartConversation: vi.fn(),
  onStop: vi.fn()
}

beforeEach(() => {
  window.document.documentElement.dataset.hermesDesktopHost = 'browser'
})

afterEach(() => {
  cleanup()
  delete window.document.documentElement.dataset.hermesDesktopHost
})

// A first tap while the prompt keyboard is up used to blur the editor and reflow the composer
// before the click landed, so every footer control needed a second tap. The press must keep focus
// on a browser host and still activate the control once.
describe('Portal composer one-tap controls', () => {
  it('keeps the editor focused through a press on mic, Talk, attach, model and effort', () => {
    wrap(
      <>
        <PortalMicButton disabled={false} levelStore={atom(0)} onDictate={vi.fn()} status="idle" />
        <PortalPrimaryActions {...primaryProps} />
        <PortalAttachMenu {...attachProps} />
        <ModelPill disabled={false} model={model} />
        <SessionViewProvider value={PRIMARY_SESSION_VIEW}>
          <ReasoningPill disabled={false} model={model} />
        </SessionViewProvider>
      </>
    )

    for (const button of [
      screen.getByRole('button', { name: 'Dictate' }),
      screen.getByRole('button', { name: 'Talk to Hermes' }),
      screen.getByRole('button', { name: 'Add files or links' }),
      screen.getByTestId('model-pill'),
      screen.getByTestId('reasoning-pill')
    ]) {
      expect(fireEvent.mouseDown(button)).toBe(false)
    }
  })

  it('still fires the action on one click after the guarded press', () => {
    const onDictate = vi.fn()
    const onStartConversation = vi.fn()

    wrap(
      <>
        <PortalMicButton disabled={false} levelStore={atom(0)} onDictate={onDictate} status="idle" />
        <PortalPrimaryActions {...primaryProps} onStartConversation={onStartConversation} />
      </>
    )

    const mic = screen.getByRole('button', { name: 'Dictate' })
    fireEvent.mouseDown(mic)
    fireEvent.click(mic)
    expect(onDictate).toHaveBeenCalledTimes(1)

    const talk = screen.getByRole('button', { name: 'Talk to Hermes' })
    fireEvent.mouseDown(talk)
    fireEvent.click(talk)
    expect(onStartConversation).toHaveBeenCalledTimes(1)
  })

  it('opens the attach menu on one pointer press', async () => {
    wrap(<PortalAttachMenu {...attachProps} />)

    const trigger = screen.getByRole('button', { name: 'Add files or links' })
    fireEvent.mouseDown(trigger)
    fireEvent.pointerDown(trigger)
    expect(await screen.findByRole('menuitem', { name: 'Link' })).toBeTruthy()
  })

  it('leaves the press blur to native Desktop', () => {
    delete window.document.documentElement.dataset.hermesDesktopHost
    wrap(<PortalMicButton disabled={false} levelStore={atom(0)} onDictate={vi.fn()} status="idle" />)

    expect(fireEvent.mouseDown(screen.getByRole('button', { name: 'Dictate' }))).toBe(true)
  })
})

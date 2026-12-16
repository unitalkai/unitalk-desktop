// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { I18nProvider } from '@/i18n'
import { $buyCreditsOpen, $creditsGate, closeBuyCreditsDialog, closeCreditsGate, openCreditsGate } from '@/store/credits-gate'

import { CreditsGateHost } from './credits-gate-dialog'

function mount() {
  return render(
    <I18nProvider configClient={null} initialLocale="en">
      <CreditsGateHost />
    </I18nProvider>
  )
}

beforeEach(() => {
  $creditsGate.set(null)
  $buyCreditsOpen.set(false)
})

afterEach(() => {
  cleanup()
  closeCreditsGate()
  closeBuyCreditsDialog()
})

describe('CreditsGateHost', () => {
  it('shows the out-of-credits popup and opens Buy credits from its action', () => {
    mount()

    act(() => openCreditsGate({ kind: 'outOfCredits', remaining: 0 }))

    expect(screen.getByRole('dialog', { name: "Whoops, looks like you're out of AI credits!" })).toBeTruthy()
    expect(
      screen.getByText('No problem! To keep the magic going, you can purchase more credits from just 10€.')
    ).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Purchase AI credits' }))

    expect(screen.queryByRole('dialog', { name: "Whoops, looks like you're out of AI credits!" })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Buy AI credits' })).toBeTruthy()
  })

  it('shows the known-cost variant with required and remaining counts', () => {
    mount()

    act(() => openCreditsGate({ kind: 'lowCredits', remaining: 49, required: 67 }))

    expect(screen.getByRole('dialog', { name: 'Not quite enough credits for this!' })).toBeTruthy()
    expect(
      screen.getByText(
        'This action requires 67 credits, but you only have 49 left. A quick top-up from just 10€ will get you right back on track!'
      )
    ).toBeTruthy()
  })
})

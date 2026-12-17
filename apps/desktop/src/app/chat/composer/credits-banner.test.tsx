// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { I18nProvider } from '@/i18n'
import { $buyCreditsOpen, $creditsGate, closeBuyCreditsDialog, closeCreditsGate } from '@/store/credits-gate'
import { $teamCredits, resetTeamCredits } from '@/store/team-credits'

import { ComposerCreditsBanner } from './credits-banner'

const SESSION = {
  activeOrganization: {
    id: 'org_1',
    imageUrl: null,
    membersCount: 1,
    name: 'Acme',
    role: 'admin',
    slug: 'acme'
  },
  enabled: true,
  error: null,
  organizations: [],
  orgRole: 'org:admin',
  status: 'signed-in' as const,
  tokenSyncError: null,
  user: {
    email: null,
    emailVerified: true,
    fullName: 'Ada',
    id: 'user_1',
    imageUrl: null,
    username: 'ada'
  }
}

const SESSION_KEY = 'org_1:user_1'

function seedCredits(credits: number) {
  $teamCredits.set({
    credits,
    error: null,
    fetchedAt: Date.now(),
    sessionKey: SESSION_KEY,
    status: 'ready'
  })
}

async function mount() {
  const { publishClerkSession } = await import('@/store/clerk-session')
  publishClerkSession(SESSION)

  return render(
    <I18nProvider configClient={null} initialLocale="en">
      <ComposerCreditsBanner />
    </I18nProvider>
  )
}

beforeEach(() => {
  $creditsGate.set(null)
  $buyCreditsOpen.set(false)
  resetTeamCredits()
})

afterEach(() => {
  cleanup()
  closeCreditsGate()
  closeBuyCreditsDialog()
  resetTeamCredits()
})

describe('ComposerCreditsBanner', () => {
  it('shows the out-of-credits banner and opens Buy credits', async () => {
    seedCredits(0)

    await mount()

    expect(await screen.findByText("You're out of AI credits.")).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Purchase AI credits' }))

    expect($buyCreditsOpen.get()).toBe(true)
  })

  it('stays hidden while credits remain', async () => {
    seedCredits(250)

    const view = await mount()

    expect(view.container.querySelector('[data-slot="composer-credits-banner"]')).toBeNull()
  })
})

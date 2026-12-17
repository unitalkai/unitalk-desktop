// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { publishClerkSession } from '@/store/clerk-session'
import { $creditsGate, closeCreditsGate } from '@/store/credits-gate'
import { $teamCredits, resetTeamCredits } from '@/store/team-credits'

import { useMiddlewareSubmit } from './use-middleware-submit'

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
  publishClerkSession(SESSION)
  $teamCredits.set({
    credits,
    error: null,
    fetchedAt: Date.now(),
    sessionKey: SESSION_KEY,
    status: 'ready'
  })
}

beforeEach(() => {
  closeCreditsGate()
  resetTeamCredits()
})

afterEach(() => {
  cleanup()
  closeCreditsGate()
  resetTeamCredits()
  vi.restoreAllMocks()
})

describe('composer credits submit gate', () => {
  it('blocks a normal submit at zero credits and opens the credits popup', async () => {
    seedCredits(0)
    const onSubmitProp = vi.fn(async () => true)
    const { result } = renderHook(() => useMiddlewareSubmit(onSubmitProp))

    let accepted = true
    await act(async () => {
      accepted = await result.current.onSubmit('draw a cat')
    })

    expect(accepted).toBe(false)
    expect(onSubmitProp).not.toHaveBeenCalled()
    expect($creditsGate.get()).toMatchObject({ kind: 'outOfCredits', remaining: 0 })
  })

  it('sends when credits remain', async () => {
    seedCredits(500)
    const onSubmitProp = vi.fn(async () => true)
    const { result } = renderHook(() => useMiddlewareSubmit(onSubmitProp))

    let accepted = false
    await act(async () => {
      accepted = await result.current.onSubmit('hello')
    })

    expect(accepted).toBe(true)
    expect(onSubmitProp).toHaveBeenCalledWith('hello', expect.any(Object))
    expect($creditsGate.get()).toBeNull()
  })

  it('lets slash commands run without credits', async () => {
    seedCredits(0)
    const onSubmitProp = vi.fn(async () => true)
    const { result } = renderHook(() => useMiddlewareSubmit(onSubmitProp))

    await act(async () => {
      await result.current.onSubmit('/help')
    })

    expect(onSubmitProp).toHaveBeenCalledWith('/help', expect.any(Object))
    expect($creditsGate.get()).toBeNull()
  })
})

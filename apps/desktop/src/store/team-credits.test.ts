// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setClerkTokenGetter } from '@/lib/clerk-session'
import { publishClerkSession } from '@/store/clerk-session'

import { $teamCredits, refreshTeamCredits, resetTeamCredits } from './team-credits'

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

beforeEach(() => {
  resetTeamCredits()
  publishClerkSession(SESSION)
  setClerkTokenGetter(async () => 'team-token')
})

afterEach(() => {
  resetTeamCredits()
  setClerkTokenGetter(null)
  vi.unstubAllGlobals()
})

describe('team credits store', () => {
  it('fetches and caches the active team credits', async () => {
    const fetchMock = vi.fn(async () => ({
      json: async () => ({ credits: 2500 }),
      ok: true
    })) as unknown as typeof fetch
    vi.stubGlobal('fetch', fetchMock)

    const first = await refreshTeamCredits({ force: true })

    expect(first).toMatchObject({ credits: 2500, sessionKey: SESSION_KEY, status: 'ready' })
    expect(fetchMock).toHaveBeenCalledWith('https://agent.unitalk.ai/api/team', {
      headers: { Authorization: 'Bearer team-token' }
    })

    await refreshTeamCredits()

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('fails open with unknown credits when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))))

    const next = await refreshTeamCredits({ force: true })

    expect(next).toMatchObject({ credits: null, sessionKey: SESSION_KEY, status: 'error' })
    expect($teamCredits.get().credits).toBeNull()
  })

  it('does not query without an active organization', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    publishClerkSession({ ...SESSION, activeOrganization: null })

    const next = await refreshTeamCredits({ force: true })

    expect(next.credits).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

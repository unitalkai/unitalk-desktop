import { beforeEach, describe, expect, it, vi } from 'vitest'

import { $clerkSession, DISABLED_CLERK_SNAPSHOT } from './clerk-session'
import { $unitalkAgent, refreshUnitalkAgent, resetUnitalkAgent } from './unitalk-agent'

const mocks = vi.hoisted(() => ({
  getAgentIdentity: vi.fn(),
  getToken: vi.fn()
}))

vi.mock('@/lib/clerk-session', () => ({ getClerkSessionToken: mocks.getToken }))

vi.mock('@/lib/unitalk-instance-api', () => ({ getUnitalkAgentIdentity: mocks.getAgentIdentity }))

function signIn(orgId = 'org_1', userId = 'user_1'): void {
  $clerkSession.set({
    ...DISABLED_CLERK_SNAPSHOT,
    activeOrganization: {
      id: orgId,
      imageUrl: null,
      membersCount: 1,
      name: 'Acme',
      role: 'admin',
      slug: 'acme'
    },
    enabled: true,
    organizations: [],
    status: 'signed-in',
    user: {
      email: 'ada@example.test',
      emailVerified: true,
      fullName: 'Ada Lovelace',
      id: userId,
      imageUrl: null,
      username: 'ada'
    }
  })
}

function signOut(): void {
  $clerkSession.set({ ...DISABLED_CLERK_SNAPSHOT })
}

beforeEach(() => {
  mocks.getAgentIdentity.mockReset().mockResolvedValue({ avatar: null, language: null, name: null })
  mocks.getToken.mockReset().mockResolvedValue('clerk-token')
  signOut()
  resetUnitalkAgent()
})

describe('unitalk agent store', () => {
  it('is unavailable while signed out and never asks for a token', async () => {
    await refreshUnitalkAgent()

    expect($unitalkAgent.get()).toEqual({
      avatar: null,
      error: null,
      language: null,
      name: null,
      status: 'unavailable'
    })
    expect(mocks.getToken).not.toHaveBeenCalled()
    expect(mocks.getAgentIdentity).not.toHaveBeenCalled()
  })

  it('loads the agent identity for the signed-in organization', async () => {
    signIn()
    mocks.getAgentIdentity.mockResolvedValue({
      avatar: 'https://cdn.unitalk.ai/avatars/med-inc.png',
      language: 'fr',
      name: 'med-inc'
    })

    await refreshUnitalkAgent()

    expect($unitalkAgent.get()).toEqual({
      avatar: 'https://cdn.unitalk.ai/avatars/med-inc.png',
      error: null,
      language: 'fr',
      name: 'med-inc',
      status: 'ready'
    })
    expect(mocks.getAgentIdentity.mock.calls[0][1]).toBe('clerk-token')
  })

  it('stays ready with no identity when the account has no agent name', async () => {
    signIn()

    await refreshUnitalkAgent()

    expect($unitalkAgent.get()).toEqual({ avatar: null, error: null, language: null, name: null, status: 'ready' })
  })

  it('records failed reads without throwing', async () => {
    signIn()
    mocks.getAgentIdentity.mockRejectedValue(new Error('Unitalk request failed (503)'))

    await refreshUnitalkAgent()

    expect($unitalkAgent.get()).toEqual({
      avatar: null,
      error: 'Unitalk request failed (503)',
      language: null,
      name: null,
      status: 'error'
    })
  })

  it('shares one request between concurrent callers', async () => {
    signIn()
    mocks.getAgentIdentity.mockResolvedValue({ avatar: null, language: null, name: 'med-inc' })

    await Promise.all([refreshUnitalkAgent(), refreshUnitalkAgent()])

    expect(mocks.getAgentIdentity).toHaveBeenCalledTimes(1)
  })

  it('never lets a stale organization response overwrite a newer one', async () => {
    signIn('org_1', 'user_1')
    type Identity = { avatar: null | string; language: null | string; name: null | string }
    let resolveFirst: (value: Identity) => void = () => undefined
    mocks.getAgentIdentity.mockReturnValueOnce(
      new Promise<Identity>(resolve => {
        resolveFirst = resolve
      })
    )

    const first = refreshUnitalkAgent()

    signIn('org_2', 'user_2')
    mocks.getAgentIdentity.mockResolvedValueOnce({ avatar: null, language: null, name: 'new-agent' })
    const second = refreshUnitalkAgent()

    await second
    resolveFirst({ avatar: null, language: null, name: 'old-agent' })
    await first

    expect($unitalkAgent.get().name).toBe('new-agent')
  })
})

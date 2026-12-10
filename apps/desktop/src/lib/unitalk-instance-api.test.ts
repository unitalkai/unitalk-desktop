import { describe, expect, it, vi } from 'vitest'

import { getUnitalkAgentIdentity, UnitalkResponseError } from './unitalk-instance-api'

function jsonFetcher(body: unknown, status = 200) {
  return vi.fn(
    async (_url: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify(body), {
        headers: { 'Content-Type': 'application/json' },
        status
      })
  )
}

const asFetch = (fetcher: ReturnType<typeof jsonFetcher>) => fetcher as unknown as typeof fetch

describe('getUnitalkAgentIdentity', () => {
  it('reads the agent name, avatar and language with a Bearer session token, never cookies', async () => {
    const fetcher = jsonFetcher({
      instance: {
        agentAvatar: 'https://cdn.unitalk.ai/avatars/med-inc.png',
        agentLanguage: '  fr-FR  ',
        agentName: '  med-inc  '
      }
    })

    await expect(getUnitalkAgentIdentity(asFetch(fetcher), 'token-1')).resolves.toEqual({
      avatar: 'https://cdn.unitalk.ai/avatars/med-inc.png',
      language: 'fr-FR',
      name: 'med-inc'
    })

    const [url, init] = fetcher.mock.calls[0]

    expect(String(url)).toBe('https://unitalk.ai/api/instance')
    expect(init).toMatchObject({
      cache: 'no-store',
      credentials: 'omit',
      headers: { Accept: 'application/json', Authorization: 'Bearer token-1' }
    })
  })

  it('returns nulls without a token', async () => {
    const fetcher = jsonFetcher({ instance: { agentAvatar: 'https://cdn.unitalk.ai/a.png', agentName: 'med-inc' } })

    await expect(getUnitalkAgentIdentity(asFetch(fetcher), null)).resolves.toEqual({
      avatar: null,
      language: null,
      name: null
    })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('returns null when the account has no instance or no agent identity', async () => {
    await expect(getUnitalkAgentIdentity(asFetch(jsonFetcher({ instance: null })), 'token-1')).resolves.toEqual({
      avatar: null,
      language: null,
      name: null
    })
    await expect(
      getUnitalkAgentIdentity(
        asFetch(jsonFetcher({ instance: { agentAvatar: null, agentLanguage: null, agentName: null } })),
        'token-1'
      )
    ).resolves.toEqual({ avatar: null, language: null, name: null })
  })

  it('ignores a non-absolute or non-http avatar URL', async () => {
    await expect(
      getUnitalkAgentIdentity(
        asFetch(jsonFetcher({ instance: { agentAvatar: '/uploads/avatar.png', agentName: 'med-inc' } })),
        'token-1'
      )
    ).resolves.toEqual({ avatar: null, language: null, name: 'med-inc' })
    await expect(
      getUnitalkAgentIdentity(
        asFetch(jsonFetcher({ instance: { agentAvatar: 'javascript:alert(1)', agentName: 'med-inc' } })),
        'token-1'
      )
    ).resolves.toEqual({ avatar: null, language: null, name: 'med-inc' })
  })

  it('rejects malformed agent fields', async () => {
    await expect(
      getUnitalkAgentIdentity(asFetch(jsonFetcher({ instance: { agentName: 42 } })), 'token-1')
    ).rejects.toThrow('Invalid Hermes instance response')
    await expect(
      getUnitalkAgentIdentity(asFetch(jsonFetcher({ instance: { agentAvatar: 42, agentName: 'med-inc' } })), 'token-1')
    ).rejects.toThrow('Invalid Hermes instance response')
    await expect(
      getUnitalkAgentIdentity(
        asFetch(jsonFetcher({ instance: { agentLanguage: 42, agentName: 'med-inc' } })),
        'token-1'
      )
    ).rejects.toThrow('Invalid Hermes instance response')
  })

  it('surfaces the Unitalk error message', async () => {
    const error = await getUnitalkAgentIdentity(
      asFetch(jsonFetcher({ error: 'Instance not found' }, 404)),
      'token-1'
    ).catch((reason: unknown) => reason)

    expect(error).toBeInstanceOf(UnitalkResponseError)
    expect(error).toMatchObject({ status: 404, message: 'Instance not found' })
  })
})

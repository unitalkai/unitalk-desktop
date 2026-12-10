import { describe, expect, it, vi } from 'vitest'

import {
  createUnitalkManagedConnection, initializeUnitalkSession, managedInstanceRequest, resolveUnitalkInstance,
  UnitalkInstanceError
} from './unitalk-instance'

const identity = { organizationId: 'org_1', sessionId: 'sess_1', userId: 'user_1' }
const instance = {
  _id: 'instance_1', app: 'hermes', ownerId: 'org_1', userId: 'user_1',
  status: 'ready', webDomain: 'agent.unitalk.ai'
}
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' }, status })

describe('Unitalk desktop instance', () => {
  it('uses the Clerk bearer to resolve the selected account and initialize the gateway session', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json({ instance }))
      .mockResolvedValueOnce(json({ url: 'https://agent.unitalk.ai/' }))
    const selected = await resolveUnitalkInstance(fetcher, 'clerk-token', identity)
    await initializeUnitalkSession(fetcher, 'clerk-token', identity, selected)
    expect(fetcher.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual(['/api/instance', '/api/auth-init'])
    for (const [, init] of fetcher.mock.calls) {
      expect(init.headers.Authorization).toBe('Bearer clerk-token')
      expect(init.redirect).toBe('error')
    }
    expect(new URL(String(fetcher.mock.calls[1][0])).searchParams.get('session')).toBe(identity.sessionId)
    expect(new URL(String(fetcher.mock.calls[1][0])).searchParams.get('instanceId')).toBe(instance._id)
  })

  it.each([
    { ...instance, ownerId: 'other' },
    { ...instance, userId: 'other' },
    { ...instance, webDomain: 'agent.unitalk.ai.attacker.test' },
    { ...instance, status: 'pending' }
  ])('rejects an invalid instance before initializing cookies', async invalid => {
    const fetcher = vi.fn().mockResolvedValue(json({ instance: invalid }))
    await expect(resolveUnitalkInstance(fetcher, 'clerk-token', identity)).rejects.toThrow()
    expect(fetcher).toHaveBeenCalledOnce()
  })

  it('rejects an auth-init redirect to a different instance', async () => {
    const fetcher = vi.fn().mockResolvedValue(json({ url: 'https://other.unitalk.ai/' }))
    await expect(initializeUnitalkSession(fetcher, 'clerk-token', identity, {
      id: instance._id, origin: 'https://agent.unitalk.ai'
    })).rejects.toThrow()
  })

  it('rejects an auth-init error returned as plain text with HTTP 200', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('Invalid or inactive session'))
    await expect(initializeUnitalkSession(fetcher, 'clerk-token', identity, {
      id: instance._id, origin: 'https://agent.unitalk.ai'
    })).rejects.toThrow('Invalid or inactive session')
  })

  it('initializes the account cookie jar before activating the gateway', async () => {
    const calls: string[] = []
    const connector = createUnitalkManagedConnection({
      clear: async () => { calls.push('clear') },
      lookup: async () => { calls.push('lookup'); return { id: instance._id, origin: 'https://agent.unitalk.ai' } },
      initialize: async () => { calls.push('cookie') },
      activate: async (_origin, current) => { current(); calls.push('activate') }
    })
    expect(await connector.connect(identity, 'token')).toEqual({ ok: true })
    expect(calls).toEqual(['clear', 'lookup', 'cookie', 'activate'])
  })

  it('does not activate a stale session when sign-out interrupts initialization', async () => {
    let finish!: () => void
    const activate = vi.fn()
    const clear = vi.fn(async () => undefined)
    const initialize = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
    const connector = createUnitalkManagedConnection({
      clear,
      lookup: async () => ({ id: instance._id, origin: 'https://agent.unitalk.ai' }),
      initialize,
      activate
    })
    const connecting = connector.connect(identity, 'token')
    await vi.waitFor(() => expect(initialize).toHaveBeenCalledOnce())
    const signingOut = connector.disconnect()
    finish()
    expect((await connecting).ok).toBe(false)
    await signingOut
    expect(activate).not.toHaveBeenCalled()
    expect(clear).toHaveBeenCalledTimes(3)
  })

  it('does not send the managed session to another gateway under the same host', () => {
    const origin = 'https://agent.unitalk.ai'
    const connections = [{ kind: 'remote', url: `${origin}/other` }]
    expect(managedInstanceRequest(`${origin}/api/auth/ws-ticket`, origin, connections)).toBe(true)
    expect(managedInstanceRequest(`${origin}/other/api/auth/ws-ticket`, origin, connections)).toBe(false)
  })

  it('does not misreport a denied auth-init as a missing organization', async () => {
    const connector = createUnitalkManagedConnection({
      clear: async () => undefined,
      lookup: async () => ({ id: instance._id, origin: 'https://agent.unitalk.ai' }),
      initialize: async () => { throw new UnitalkInstanceError('Access denied', 403, '/api/auth-init') },
      activate: async () => undefined
    })
    expect(await connector.connect(identity, 'token')).toEqual({ ok: false, error: 'Access denied', status: 0 })
  })
})

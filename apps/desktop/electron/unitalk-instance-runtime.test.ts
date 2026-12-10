import type { Session } from 'electron'
import { expect, it, vi } from 'vitest'

import { createUnitalkInstanceRuntime } from './unitalk-instance-runtime'

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })

it('initializes and clears the same isolated jar used by the managed gateway', async () => {
  const calls: string[] = []
  const jar = {
    clearStorageData: vi.fn(async () => { calls.push('clear') }),
    fetch: vi.fn(async () => { calls.push('auth-init'); return json({ url: 'https://agent.unitalk.ai/' }) })
  }
  const runtime = createUnitalkInstanceRuntime({
    activate: async (_origin, current) => { current(); calls.push('activate') },
    captureCookies: async () => { calls.push('capture') },
    clearMirror: () => { calls.push('clear-mirror') },
    currentConfig: () => ({ mode: 'remote', remote: { url: 'https://agent.unitalk.ai' } }),
    fetch: async () => json({ instance: {
      _id: 'instance_1', app: 'hermes', ownerId: 'org_1', userId: 'user_1',
      status: 'ready', webDomain: 'agent.unitalk.ai'
    } }),
    isAuthRejection: () => true,
    notifyReauth: vi.fn(),
    registry: () => ({ connections: [{ id: 'other', kind: 'remote', url: 'https://agent.unitalk.ai/other' }] }),
    session: () => jar as unknown as Session
  })
  expect(await runtime.connect({ organizationId: 'org_1', sessionId: 'sess_1', userId: 'user_1' }, 'token'))
    .toEqual({ ok: true })
  const partition = runtime.partition('https://agent.unitalk.ai/api/auth/ws-ticket')
  expect(partition).toMatch(/^persist:unitalk-instance-[a-f0-9]+$/)
  expect(runtime.partition('https://agent.unitalk.ai/other/api/status')).toBeNull()
  expect(calls).toEqual(['auth-init', 'capture', 'activate'])
  await runtime.disconnect()
  expect(calls).toEqual(['auth-init', 'capture', 'activate', 'clear-mirror', 'clear'])
  expect(runtime.partition('https://agent.unitalk.ai/api/status')).toBe(partition)
})

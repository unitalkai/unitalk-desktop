import { describe, expect, it, vi } from 'vitest'

import { createDesktopInstanceSession } from './desktop-instance'

const first = { organizationId: 'org_1', sessionId: 'session_1', userId: 'user_1' }
const second = { ...first, organizationId: 'org_2' }

describe('desktop instance session', () => {
  it('blocks the viewer until the signed-in instance is connected and clears it on sign-out', async () => {
    const connect = vi.fn(async () => undefined)
    const disconnect = vi.fn(async () => undefined)
    const pause = vi.fn()
    const session = createDesktopInstanceSession({
      connect, disconnect, pause, token: async () => 'fresh-token'
    })
    await session.synchronize(first)
    expect(connect).toHaveBeenCalledWith(first, 'fresh-token')
    expect(session.state.get()).toMatchObject({ identity: first, status: 'ready' })
    await session.synchronize(null)
    expect(disconnect).toHaveBeenCalled()
    expect(session.state.get().status).toBe('signed-out')
    expect(pause).toHaveBeenCalledTimes(2)
  })

  it('does not publish an obsolete connection when the organization changes during lookup', async () => {
    let finish!: () => void
    const connect = vi.fn()
      .mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
      .mockResolvedValue(undefined)
    const session = createDesktopInstanceSession({
      connect, disconnect: async () => undefined, pause: () => undefined, token: async () => 'fresh-token'
    })
    const old = session.synchronize(first)
    await vi.waitFor(() => expect(connect).toHaveBeenCalledOnce())
    const next = session.synchronize(second)
    finish()
    await Promise.all([old, next])
    expect(session.state.get()).toMatchObject({ identity: second, status: 'ready' })
    expect(connect).toHaveBeenLastCalledWith(second, 'fresh-token')
  })

  it('clears the managed session before signing out of Clerk', async () => {
    const order: string[] = []
    const session = createDesktopInstanceSession({
      connect: async () => undefined,
      disconnect: async () => { order.push('disconnect') },
      pause: () => undefined,
      token: async () => 'fresh-token'
    })
    await session.synchronize(first)
    await session.synchronize(null, async () => { order.push('clerk sign-out') })
    expect(order).toEqual(['disconnect', 'clerk sign-out'])
  })
})

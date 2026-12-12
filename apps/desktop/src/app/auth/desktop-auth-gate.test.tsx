// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { type ReactNode, useEffect, useSyncExternalStore } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type * as ClerkSessionStore from '@/store/clerk-session'

import { AuthGate } from './auth-gate'

const mocks = vi.hoisted(() => ({
  auth: { isLoaded: true, isSignedIn: true, orgId: 'org_1', sessionId: 'session_1', userId: 'user_1' },
  connect: vi.fn(),
  disconnect: vi.fn(),
  getToken: vi.fn(),
  close: vi.fn(),
  closeSecondary: vi.fn(),
  listeners: new Set<() => void>()
}))

vi.mock('@clerk/electron/react', () => ({
  ClerkProvider: ({ children }: { children: ReactNode }) => children,
  SignIn: () => <div>Sign in</div>,
  SignUp: () => null,
  useAuth: () => useSyncExternalStore(
    listener => { mocks.listeners.add(listener); return () => { mocks.listeners.delete(listener) } },
    () => mocks.auth
  )
}))
vi.mock('@clerk/react', () => ({
  ClerkProvider: ({ children }: { children: ReactNode }) => children,
  useClerk: () => ({ session: { getToken: mocks.getToken } })
}))
vi.mock('@/lib/clerk-config', () => ({ clerkBrowserEnabled: false, clerkEnabled: true, clerkPublishableKey: 'test' }))
vi.mock('@/store/gateway', () => ({
  activeGateway: () => ({ close: mocks.close }),
  closeSecondaryGateways: mocks.closeSecondary
}))
vi.mock('@/store/gateway-switch', () => ({ beginGatewaySwitch: () => 1, endGatewaySwitch: () => undefined }))
vi.mock('@/store/clerk-session', async importOriginal => ({
  ...(await importOriginal<typeof ClerkSessionStore>()),
  clerkSessionHost: { signOut: vi.fn() }
}))
vi.mock('./browser-clerk-auth-gate', () => ({ BrowserClerkAuthGate: () => null }))
vi.mock('./webapp-instance-status', () => ({
  WebappInstanceStatus: ({ state }: { state: { status: string } }) => <div>{state.status}</div>
}))
vi.mock('./clerk-session-bridge', () => ({
  ClerkSessionBridge: ({ instanceSession }: { instanceSession: { synchronize: (identity: unknown) => Promise<void> } }) => {
    const { orgId, sessionId, userId } = useSyncExternalStore(
      listener => { mocks.listeners.add(listener); return () => { mocks.listeners.delete(listener) } },
      () => mocks.auth
    )
    useEffect(() => {
      void instanceSession.synchronize({ organizationId: orgId, sessionId, userId })
    }, [instanceSession, orgId, sessionId, userId])
    return null
  }
}))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.auth.isSignedIn = true
  mocks.auth.orgId = 'org_1'
  mocks.getToken.mockResolvedValue('fresh-token')
  mocks.connect.mockResolvedValue({ ok: true })
  mocks.disconnect.mockResolvedValue(undefined)
  Object.defineProperty(window, 'hermesDesktop', {
    configurable: true,
    value: { unitalkInstance: {
      connect: mocks.connect, disconnect: mocks.disconnect, onReauth: () => () => undefined
    } }
  })
})

afterEach(cleanup)

describe('Desktop Clerk instance gate', () => {
  it('waits for the managed connection before mounting the desktop', async () => {
    let finish!: (value: { ok: boolean }) => void
    mocks.connect.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    render(<AuthGate><div>desktop content</div></AuthGate>)
    await waitFor(() => expect(mocks.connect).toHaveBeenCalledOnce())
    expect(screen.queryByText('desktop content')).toBeNull()
    expect(mocks.connect).toHaveBeenCalledWith(
      { organizationId: 'org_1', sessionId: 'session_1', userId: 'user_1' }, 'fresh-token'
    )
    await act(async () => finish({ ok: true }))
    await screen.findByText('desktop content')
  })

  it('blocks the previous viewer while switching organizations', async () => {
    render(<AuthGate><div>desktop content</div></AuthGate>)
    await screen.findByText('desktop content')
    mocks.connect.mockResolvedValueOnce({ ok: false, status: 409, error: 'Inactive' })
    act(() => {
      mocks.auth = { ...mocks.auth, orgId: 'org_2' }
      mocks.listeners.forEach(listener => listener())
    })
    await screen.findByText('inactive')
    expect(screen.queryByText('desktop content')).toBeNull()
    expect(mocks.closeSecondary).toHaveBeenCalled()
    expect(mocks.connect).toHaveBeenLastCalledWith(
      { organizationId: 'org_2', sessionId: 'session_1', userId: 'user_1' }, 'fresh-token'
    )
  })
})

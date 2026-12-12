import { ClerkProvider as ElectronClerkProvider, SignIn, SignUp, useAuth } from '@clerk/electron/react'
import { ClerkProvider as BrowserClerkProvider, useClerk } from '@clerk/react'
import { useStore } from '@nanostores/react'
import { type ReactNode, useEffect, useState } from 'react'

import { clerkBrowserEnabled, clerkEnabled, clerkPublishableKey } from '@/lib/clerk-config'
import { clerkErrorMessage } from '@/lib/clerk-session-operations'
import { $clerkSigningOut, clerkSessionHost } from '@/store/clerk-session'
import { createDesktopInstanceSession, DesktopInstanceError } from '@/store/desktop-instance'
import { activeGateway, closeSecondaryGateways } from '@/store/gateway'
import { beginGatewaySwitch, endGatewaySwitch } from '@/store/gateway-switch'
import { sameWebappIdentity } from '@/store/webapp-identity'

import { BrowserClerkAuthGate } from './browser-clerk-auth-gate'
import { ClerkSessionBridge } from './clerk-session-bridge'
import { WebappInstanceStatus } from './webapp-instance-status'

const AUTH_CHANNEL = 'unitalk-auth'
type AuthMode = 'sign-in' | 'sign-up'

const authMode = (): AuthMode => (window.location.hash.includes('/sign-up') ? 'sign-up' : 'sign-in')

export function AuthGate({ children }: { children: ReactNode }) {
  if (clerkEnabled) {
    return (
      <ElectronClerkProvider publishableKey={clerkPublishableKey}>
        <ClerkAuthGate>{children}</ClerkAuthGate>
      </ElectronClerkProvider>
    )
  }

  if (clerkBrowserEnabled) {
    return (
      <BrowserClerkProvider publishableKey={clerkPublishableKey}>
        <BrowserClerkAuthGate>{children}</BrowserClerkAuthGate>
      </BrowserClerkProvider>
    )
  }

  return <>{children}</>
}

function ClerkAuthGate({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth()
  const signingOut = useStore($clerkSigningOut)
  const [mode, setMode] = useState<AuthMode>(authMode)

  useEffect(() => {
    const onHashChange = () => setMode(authMode())

    window.addEventListener('hashchange', onHashChange)

    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  useEffect(() => {
    if (!isLoaded) {
      return
    }

    const channel = new BroadcastChannel(AUTH_CHANNEL)
    channel.postMessage({ type: isSignedIn ? 'signed-in' : 'signed-out' })
    channel.close()
  }, [isLoaded, isSignedIn])

  useEffect(() => {
    if (isLoaded && !isSignedIn) {
      void window.hermesDesktop.unitalkInstance.disconnect().catch(error => console.error('Unitalk sign-out failed', error))
    }
  }, [isLoaded, isSignedIn])

  useEffect(() => {
    if (!isLoaded) {
      return
    }

    const channel = new BroadcastChannel(AUTH_CHANNEL)

    channel.onmessage = event => {
      const type = event.data?.type

      if ((type === 'signed-out' && isSignedIn) || (type === 'signed-in' && !isSignedIn)) {
        window.location.reload()
      }
    }

    return () => channel.close()
  }, [isLoaded, isSignedIn])

  useEffect(() => {
    if (isSignedIn && (window.location.hash.includes('/sign-in') || window.location.hash.includes('/sign-up'))) {
      window.location.hash = '#/'
    }
  }, [isSignedIn])

  if (!isSignedIn) {
    // Blank the sign-in screen during an explicit sign-out; the bridge redirects to Unitalk.
    if (signingOut) {
      return null
    }

    return (
      <div className="fixed inset-0 overflow-y-auto">
        <div className="flex min-h-full items-center justify-center p-6">
          {mode === 'sign-up' ? (
            <SignUp routing="hash" signInUrl="#/sign-in" />
          ) : (
            <SignIn routing="hash" signUpUrl="#/sign-up" />
          )}
        </div>
      </div>
    )
  }

  return <DesktopInstanceGate>{children}</DesktopInstanceGate>
}

function DesktopInstanceGate({ children }: { children: ReactNode }) {
  const clerk = useClerk()
  const { isLoaded, isSignedIn, orgId, sessionId, userId } = useAuth()
  const [actionError, setActionError] = useState<null | string>(null)
  const [session] = useState(() => createDesktopInstanceSession({
    connect: async (identity, token) => {
      const result = await window.hermesDesktop.unitalkInstance.connect(identity, token)
      if (!result.ok) {throw new DesktopInstanceError(result.error ?? 'Could not connect to Unitalk', result.status ?? 0)}
    },
    disconnect: () => window.hermesDesktop.unitalkInstance.disconnect(),
    pause: () => {
      const switching = beginGatewaySwitch()
      try {
        closeSecondaryGateways()
        activeGateway()?.close()
      } finally {
        endGatewaySwitch(switching)
      }
    },
    token: async () => (await clerk.session?.getToken({ skipCache: true })) ?? null
  }))
  const state = useStore(session.state)
  const signingOut = useStore($clerkSigningOut)
  const identity = isSignedIn && sessionId && userId
    ? { organizationId: orgId ?? null, sessionId, userId }
    : null
  const ready = isLoaded && isSignedIn && state.status === 'ready' && sameWebappIdentity(state.identity, identity)

  useEffect(() => window.hermesDesktop.unitalkInstance.onReauth(() => {
    const current = session.state.get()
    if (current.status === 'ready' && current.identity) {
      void session.retry(current.identity)
    }
  }), [session])

  return (
    <>
      {/* Kept mounted through sign-out: it owns the gateway teardown and the redirect. */}
      <ClerkSessionBridge instanceSession={session} redirectOnSignOut />
      {signingOut ? null : ready ? children : (
        <div className="fixed inset-0 flex items-center justify-center overflow-y-auto p-6">
          <WebappInstanceStatus
            actionError={actionError}
            onRetry={() => { setActionError(null); void session.retry(identity) }}
            onSignOut={() => {
              setActionError(null)
              void clerkSessionHost.signOut().catch(error => setActionError(clerkErrorMessage(error)))
            }}
            pending={!isLoaded || state.status === 'checking' || (state.status === 'ready' && !ready)}
            signedIn={Boolean(isSignedIn)}
            state={state}
          />
        </div>
      )}
    </>
  )
}

import { atom } from 'nanostores'

import { clerkErrorMessage } from '@/lib/clerk-session-operations'

import { sameWebappIdentity, type WebappIdentity } from './webapp-identity'
import type { WebappInstanceState } from './webapp-instance'

interface DesktopInstanceOptions {
  connect: (identity: WebappIdentity, token: string) => Promise<void>
  disconnect: () => Promise<void>
  pause: () => void
  token: () => Promise<null | string>
}

export class DesktopInstanceError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

/** Serialize account changes so an older cookie write cannot overtake a newer identity. */
export function createDesktopInstanceSession(options: DesktopInstanceOptions) {
  const state = atom<WebappInstanceState>({ error: null, identity: null, status: 'checking' })
  let active: {
    changing: boolean
    controller: AbortController
    identity: WebappIdentity | null
    promise: Promise<void>
  } | null = null
  let queue = Promise.resolve()

  function synchronize(identity: WebappIdentity | null, change?: () => Promise<unknown>): Promise<void> {
    if (!change && active && sameWebappIdentity(active.identity, identity)) {
      return active.promise
    }

    if (!change && active?.changing && identity &&
      active.identity?.sessionId === identity.sessionId && active.identity?.userId === identity.userId) {
      return active.promise
    }

    active?.controller.abort()
    const controller = new AbortController()
    state.set({ error: null, identity, status: 'checking' })
    options.pause()

    const promise = queue.then(async () => {
      if (controller.signal.aborted) {return}
      try {
        if (!identity) {
          await options.disconnect()
        }
        await change?.()
        if (active?.controller === controller) {active.changing = false}
        if (controller.signal.aborted) {return}
        if (identity) {
          const token = await options.token()
          if (!token) {throw new DesktopInstanceError('Your Unitalk session has expired.', 401)}
          if (controller.signal.aborted) {return}
          await options.connect(identity, token)
        }
        if (!controller.signal.aborted) {
          state.set({ error: null, identity, status: identity ? 'ready' : 'signed-out' })
        }
      } catch (error) {
        if (active?.controller === controller) {active.changing = false}
        if (controller.signal.aborted) {return}
        const status = error instanceof DesktopInstanceError
          ? ({ 401: 'unauthorized', 403: 'organization-required', 404: 'missing', 409: 'inactive' } as const)[
              error.status as 401 | 403 | 404 | 409
            ] ?? 'error'
          : 'error'
        state.set({ error: clerkErrorMessage(error), identity, status })
      }
    })
    active = { changing: Boolean(change), controller, identity, promise }
    queue = promise

    return promise.then(() => {
      if (change && !controller.signal.aborted && state.get().status === 'error') {
        throw new Error(state.get().error ?? 'Could not switch instance')
      }
    })
  }

  return {
    state,
    synchronize,
    retry: (identity: WebappIdentity | null = active?.identity ?? null) => {
      active?.controller.abort()
      active = null
      return synchronize(identity)
    },
    dispose: () => {
      active?.controller.abort()
      active = null
    }
  }
}

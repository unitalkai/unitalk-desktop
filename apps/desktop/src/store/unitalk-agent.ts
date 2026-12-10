import { atom } from 'nanostores'

import { getClerkSessionToken } from '@/lib/clerk-session'
import { Codecs, persistentAtom } from '@/lib/persisted'
import { getUnitalkAgentIdentity } from '@/lib/unitalk-instance-api'

import { $clerkSession, type ClerkSessionSnapshot } from './clerk-session'

export type UnitalkAgentStatus = 'idle' | 'loading' | 'ready' | 'unavailable' | 'error'

export interface UnitalkAgentState {
  avatar: null | string
  error: null | string
  language: null | string
  name: null | string
  status: UnitalkAgentStatus
}

export const $unitalkAgent = atom<UnitalkAgentState>({
  avatar: null,
  error: null,
  language: null,
  name: null,
  status: 'idle'
})

/** Per-identity (org:user) record of the agent language already applied to the
 *  app, so a later manual language pick is not overridden on the next launch.
 *  Keyed by `unitalkAgentSessionKey`; the value is the normalized locale. */
export const $unitalkAgentLanguageApplied = persistentAtom<Record<string, string>>(
  'hermes.desktop.unitalkAgentLanguageApplied.v1',
  {},
  Codecs.stringRecord
)

let generation = 0
let inFlight: null | Promise<void> = null
let inFlightKey: null | string = null

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function unitalkAgentSessionKey(session: ClerkSessionSnapshot): null | string {
  const orgId = session.activeOrganization?.id
  const userId = session.user?.id

  return session.status === 'signed-in' && orgId && userId ? `${orgId}:${userId}` : null
}

/**
 * Load the Unitalk agent identity (`/api/instance` → `instance.agentName`,
 * `instance.agentAvatar`, `instance.agentLanguage`) for the signed-in
 * user/organization. Concurrent callers share one request; a session change
 * invalidates the in-flight read so a stale identity can never win.
 */
export function refreshUnitalkAgent(): Promise<void> {
  const key = unitalkAgentSessionKey($clerkSession.get())

  if (!key) {
    generation += 1
    inFlight = null
    inFlightKey = null
    $unitalkAgent.set({ avatar: null, error: null, language: null, name: null, status: 'unavailable' })

    return Promise.resolve()
  }

  if (inFlight && inFlightKey === key) {
    return inFlight
  }

  const current = ++generation
  inFlightKey = key
  $unitalkAgent.set({ avatar: null, error: null, language: null, name: null, status: 'loading' })

  const run = (async () => {
    try {
      const token = await getClerkSessionToken()
      const identity = await getUnitalkAgentIdentity(fetch, token)

      if (current === generation) {
        $unitalkAgent.set({ ...identity, error: null, status: 'ready' })
      }
    } catch (error) {
      if (current === generation) {
        $unitalkAgent.set({
          avatar: null,
          error: messageOf(error),
          language: null,
          name: null,
          status: 'error'
        })
      }
    } finally {
      if (current === generation) {
        inFlight = null
        inFlightKey = null
      }
    }
  })()

  inFlight = run

  return run
}

export function resetUnitalkAgent(): void {
  generation += 1
  inFlight = null
  inFlightKey = null
  $unitalkAgent.set({ avatar: null, error: null, language: null, name: null, status: 'idle' })
}

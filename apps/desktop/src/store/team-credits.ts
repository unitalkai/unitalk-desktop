import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useEffect } from 'react'

import { getClerkSessionToken } from '@/lib/clerk-session'

import { $clerkSession } from './clerk-session'

export interface TeamCredits {
  credits: number
  maxBudgetUsd: number
  spendUsd: number
  teamAlias: null | string
  teamId: string
}

export type TeamCreditsStatus = 'error' | 'idle' | 'loading' | 'ready' | 'unavailable'

export interface TeamCreditsState {
  credits: null | number
  error: null | string
  fetchedAt: null | number
  sessionKey: null | string
  status: TeamCreditsStatus
}

export interface UseTeamCreditsOptions {
  organizationId?: null | string
  signedIn?: boolean
  userId?: null | string
}

const TEAM_CREDITS_URL = 'https://agent.unitalk.ai/api/team'
const TEAM_CREDITS_REFRESH_MS = 60_000
const TEAM_CREDITS_SUBMIT_MAX_AGE_MS = 10_000

const EMPTY_STATE: TeamCreditsState = {
  credits: null,
  error: null,
  fetchedAt: null,
  sessionKey: null,
  status: 'idle'
}

export const $teamCredits = atom<TeamCreditsState>({ ...EMPTY_STATE })

let generation = 0
let inFlight: null | Promise<TeamCreditsState> = null
let inFlightKey: null | string = null

export function teamCreditsSessionKey(input: UseTeamCreditsOptions): null | string {
  const session = $clerkSession.get()
  const signedIn = input.signedIn ?? session.status === 'signed-in'
  const organizationId = input.organizationId !== undefined ? input.organizationId : (session.activeOrganization?.id ?? null)
  const userId = input.userId !== undefined ? input.userId : (session.user?.id ?? null)

  return signedIn && organizationId && userId ? `${organizationId}:${userId}` : null
}

export function resetTeamCredits(): void {
  generation += 1
  inFlight = null
  inFlightKey = null
  $teamCredits.set({ ...EMPTY_STATE })
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error || 'Team credits request failed')
}

export async function refreshTeamCredits(options: {
  force?: boolean
  key?: null | string
} = {}): Promise<TeamCreditsState> {
  const key = options.key ?? teamCreditsSessionKey({})

  if (!key) {
    $teamCredits.set({ ...EMPTY_STATE, status: 'unavailable' })

    return $teamCredits.get()
  }

  const current = $teamCredits.get()

  if (
    !options.force &&
    current.sessionKey === key &&
    current.status === 'ready' &&
    current.fetchedAt !== null &&
    Date.now() - current.fetchedAt < TEAM_CREDITS_REFRESH_MS
  ) {
    return current
  }

  if (inFlight && inFlightKey === key) {
    return inFlight
  }

  const currentGeneration = ++generation

  inFlightKey = key
  $teamCredits.set({
    credits: current.sessionKey === key ? current.credits : null,
    error: null,
    fetchedAt: current.sessionKey === key ? current.fetchedAt : null,
    sessionKey: key,
    status: 'loading'
  })

  const run = (async (): Promise<TeamCreditsState> => {
    try {
      const token = await getClerkSessionToken()

      if (!token) {
        throw new Error('unauthorized')
      }

      const response = await fetch(TEAM_CREDITS_URL, {
        headers: { Authorization: `Bearer ${token}` }
      })

      if (!response.ok) {
        throw new Error(`TEAM_CREDITS_HTTP_${response.status}`)
      }

      const data = (await response.json()) as Partial<TeamCredits>
      const credits = Number(data?.credits)

      if (!Number.isFinite(credits)) {
        throw new Error('Invalid team credits response')
      }

      const next: TeamCreditsState = {
        credits: Math.max(0, Math.floor(credits)),
        error: null,
        fetchedAt: Date.now(),
        sessionKey: key,
        status: 'ready'
      }

      if (currentGeneration === generation) {
        $teamCredits.set(next)
      }

      return next
    } catch (error) {
      const previous = $teamCredits.get()
      const sameKey = previous.sessionKey === key
      const next: TeamCreditsState = {
        credits: sameKey ? previous.credits : null,
        error: messageOf(error),
        fetchedAt: sameKey ? previous.fetchedAt : null,
        sessionKey: key,
        status: 'error'
      }

      if (currentGeneration === generation) {
        $teamCredits.set(next)
      }

      return next
    } finally {
      if (inFlightKey === key) {
        inFlight = null
        inFlightKey = null
      }
    }
  })()

  inFlight = run

  return run
}

export async function ensureTeamCreditsForSubmit(): Promise<TeamCreditsState> {
  const key = teamCreditsSessionKey({})

  if (!key) {
    return $teamCredits.get()
  }

  const current = $teamCredits.get()

  if (
    current.sessionKey === key &&
    current.status === 'ready' &&
    current.fetchedAt !== null &&
    Date.now() - current.fetchedAt < TEAM_CREDITS_SUBMIT_MAX_AGE_MS
  ) {
    return current
  }

  return refreshTeamCredits({ force: true, key })
}

export function useTeamCredits(options: UseTeamCreditsOptions = {}): TeamCreditsState {
  const session = useStore($clerkSession)
  const signedIn = options.signedIn ?? session.status === 'signed-in'
  const organizationId =
    options.organizationId !== undefined ? options.organizationId : (session.activeOrganization?.id ?? null)
  const userId = options.userId !== undefined ? options.userId : (session.user?.id ?? null)
  const key = signedIn && organizationId && userId ? `${organizationId}:${userId}` : null
  const state = useStore($teamCredits)

  useEffect(() => {
    if (!key) {
      $teamCredits.set({ ...EMPTY_STATE, status: 'unavailable' })

      return
    }

    void refreshTeamCredits({ key })
    const timer = window.setInterval(() => {
      void refreshTeamCredits({ force: true, key })
    }, TEAM_CREDITS_REFRESH_MS)

    return () => {
      window.clearInterval(timer)
    }
  }, [key])

  if (!key) {
    return state.sessionKey === null ? state : { ...EMPTY_STATE, status: 'unavailable' }
  }

  if (state.sessionKey !== key) {
    return { ...EMPTY_STATE, sessionKey: key, status: 'loading' }
  }

  return state
}

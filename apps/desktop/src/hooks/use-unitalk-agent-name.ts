import { useStore } from '@nanostores/react'
import { useEffect } from 'react'

import { $clerkSession } from '@/store/clerk-session'
import { $unitalkAgent, refreshUnitalkAgent } from '@/store/unitalk-agent'

/** The signed-in Unitalk agent name, or null while signed out / unavailable / still loading. */
export function useUnitalkAgentName(): null | string {
  const agent = useStore($unitalkAgent)
  const session = useStore($clerkSession)
  const orgId = session.activeOrganization?.id ?? null
  const userId = session.user?.id ?? null

  useEffect(() => {
    void refreshUnitalkAgent()
  }, [orgId, session.status, userId])

  return agent.name
}

/** The signed-in Unitalk agent avatar URL, or null while signed out / unavailable / still loading. */
export function useUnitalkAgentAvatar(): null | string {
  const agent = useStore($unitalkAgent)
  const session = useStore($clerkSession)
  const orgId = session.activeOrganization?.id ?? null
  const userId = session.user?.id ?? null

  useEffect(() => {
    void refreshUnitalkAgent()
  }, [orgId, session.status, userId])

  return agent.avatar
}

/** The language chosen during Unitalk onboarding, or null while signed out / unavailable / still loading. */
export function useUnitalkAgentLanguage(): null | string {
  const agent = useStore($unitalkAgent)
  const session = useStore($clerkSession)
  const orgId = session.activeOrganization?.id ?? null
  const userId = session.user?.id ?? null

  useEffect(() => {
    void refreshUnitalkAgent()
  }, [orgId, session.status, userId])

  return agent.language
}

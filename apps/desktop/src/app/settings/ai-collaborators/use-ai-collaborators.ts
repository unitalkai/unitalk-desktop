import { useAuth, useOrganization, useUser } from '@clerk/react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { getClerkSessionToken } from '@/lib/clerk-session'
import { assignUnitalkCollaboratorOwner } from '@/lib/unitalk-instance-api'

import {
  type AiCollaboratorCurrentUser,
  type AiCollaboratorMembership,
  type AiCollaboratorOwnerOption,
  type AiCollaboratorRow,
  buildAiCollaborators,
  buildOwnerOptions
} from './ai-collaborators-data'

export interface AiCollaboratorsState {
  assignOwner: (row: AiCollaboratorRow, ownerId: string) => Promise<void>
  error: unknown
  isAdmin: boolean
  isLoading: boolean
  ownerOptions: AiCollaboratorOwnerOption[]
  retry: () => Promise<void>
  rows: AiCollaboratorRow[]
  setLocalName: (row: AiCollaboratorRow, name: string) => void
}

export function useAiCollaborators(fallbackAgentName: string): AiCollaboratorsState {
  const { orgRole } = useAuth()
  const { user } = useUser()
  const isAdmin = orgRole === 'org:admin'
  const { memberships } = useOrganization({
    memberships: { infinite: true, keepPreviousData: true, pageSize: 100 }
  })
  const [ownerOverrides, setOwnerOverrides] = useState<Record<string, string>>({})
  const [nameOverrides, setNameOverrides] = useState<Record<string, string>>({})

  useEffect(() => {
    if (memberships?.hasNextPage && !memberships.isFetching) {
      void memberships.fetchNext()
    }
  }, [memberships, memberships?.hasNextPage, memberships?.isFetching])

  const currentUser = useMemo<AiCollaboratorCurrentUser | null>(
    () =>
      user
        ? {
            email: user.primaryEmailAddress?.emailAddress ?? user.emailAddresses?.[0]?.emailAddress ?? null,
            id: user.id,
            imageUrl: user.imageUrl ?? null,
            name: user.fullName ?? user.username ?? null
          }
        : null,
    [user]
  )

  const membershipsData = useMemo<readonly AiCollaboratorMembership[]>(
    () => (memberships?.data ?? []) as AiCollaboratorMembership[],
    [memberships?.data]
  )

  const rows = useMemo(
    () => buildAiCollaborators(membershipsData, currentUser, fallbackAgentName, ownerOverrides, nameOverrides),
    [currentUser, fallbackAgentName, membershipsData, nameOverrides, ownerOverrides]
  )

  const ownerOptions = useMemo(() => buildOwnerOptions(membershipsData), [membershipsData])

  const assignOwner = useCallback(
    async (row: AiCollaboratorRow, ownerId: string) => {
      if (!row.instanceId) {
        throw new Error('Missing AI Collaborator instance')
      }

      const token = await getClerkSessionToken().catch(() => null)

      if (!token) {
        throw new Error('Sign in to assign an owner')
      }

      await assignUnitalkCollaboratorOwner(fetch, token, { instanceId: row.instanceId, userId: ownerId })
      setOwnerOverrides(previous => ({ ...previous, [row.key]: ownerId }))

      try {
        await memberships?.revalidate?.()
      } catch {
        // The assignment already succeeded; keep the optimistic owner until the next refresh.
      }
    },
    [memberships]
  )

  const retry = useCallback(async () => {
    await memberships?.revalidate?.()
  }, [memberships])

  const setLocalName = useCallback((row: AiCollaboratorRow, name: string) => {
    setNameOverrides(previous => ({ ...previous, [row.key]: name }))
  }, [])

  const data = memberships?.data ?? []

  return {
    assignOwner,
    error: memberships?.error ?? null,
    isAdmin,
    isLoading: !memberships || (memberships.isLoading && data.length === 0),
    ownerOptions,
    retry,
    rows,
    setLocalName
  }
}

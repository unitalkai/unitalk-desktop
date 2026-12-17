import { isRecord } from '@hermes/shared/i18n'

export const AI_COLLABORATORS_PAGE_SIZE = 10

export interface AiCollaboratorPublicUserData {
  firstName?: null | string
  identifier?: null | string
  imageUrl?: null | string
  lastName?: null | string
  userId?: null | string
}

export interface AiCollaboratorMembership {
  id?: string
  publicMetadata?: unknown
  publicUserData?: AiCollaboratorPublicUserData | null
  role?: null | string
  roleName?: null | string
}

export interface AiCollaboratorCurrentUser {
  email?: null | string
  id?: null | string
  imageUrl?: null | string
  name?: null | string
}

export interface AiCollaboratorMetadata {
  agentName: null | string
  instanceId: null | string
  ownerId: null | string
}

export interface AiCollaboratorOwner {
  email: null | string
  imageUrl: null | string
  isCurrentUser: boolean
  name: null | string
  userId: null | string
}

export interface AiCollaboratorRow {
  agentEmail: string
  agentUserId: null | string
  imageUrl: null | string
  instanceId: null | string
  key: string
  name: string
  owner: AiCollaboratorOwner
}

export interface AiCollaboratorOwnerOption {
  email: string
  imageUrl: null | string
  label: string
  userId: string
}

export interface AiCollaboratorPage {
  endIndex: number
  page: number
  rows: AiCollaboratorRow[]
  startIndex: number
  totalPages: number
}

const text = (value: unknown): null | string => {
  if (typeof value !== 'string') {
    return null
  }

  const trimmed = value.trim()

  return trimmed ? trimmed : null
}

export function isAiCollaboratorMembership(membership: AiCollaboratorMembership): boolean {
  const role = (membership.role ?? '').toLowerCase()
  const firstName = (membership.publicUserData?.firstName ?? '').toLowerCase()
  const lastName = (membership.publicUserData?.lastName ?? '').toLowerCase()
  const identifier = (membership.publicUserData?.identifier ?? '').toLowerCase()

  return (
    role.includes('ai_collaborator') ||
    role.includes('collaborator') ||
    role.includes('agent') ||
    identifier.includes('agent') ||
    firstName.includes('agent') ||
    lastName.includes('agent')
  )
}

export function readAiCollaboratorMetadata(value: unknown): AiCollaboratorMetadata {
  if (!isRecord(value)) {
    return { agentName: null, instanceId: null, ownerId: null }
  }

  const hermesInstance = isRecord(value.hermesInstance) ? value.hermesInstance : null

  return {
    agentName: text(hermesInstance?.agentName),
    instanceId: text(hermesInstance?.id),
    ownerId: text(value.ownerId)
  }
}

function publicDisplayName(publicUserData: AiCollaboratorPublicUserData | null | undefined): null | string {
  if (!publicUserData) {
    return null
  }

  return (
    [publicUserData.firstName, publicUserData.lastName].filter(Boolean).join(' ').trim() ||
    text(publicUserData.identifier)
  )
}

function resolveOwner(
  ownerId: null | string,
  memberships: readonly AiCollaboratorMembership[],
  currentUser: AiCollaboratorCurrentUser | null | undefined
): AiCollaboratorOwner {
  if (!ownerId) {
    return { email: null, imageUrl: null, isCurrentUser: false, name: null, userId: null }
  }

  const matched = memberships.find(membership => membership.publicUserData?.userId === ownerId)
  const matchedUser = matched?.publicUserData

  if (currentUser && currentUser.id === ownerId) {
    return {
      email: text(currentUser.email) ?? text(matchedUser?.identifier),
      imageUrl: text(currentUser.imageUrl) ?? text(matchedUser?.imageUrl),
      isCurrentUser: true,
      name: text(currentUser.name) ?? publicDisplayName(matchedUser),
      userId: ownerId
    }
  }

  if (matchedUser) {
    return {
      email: text(matchedUser.identifier),
      imageUrl: text(matchedUser.imageUrl),
      isCurrentUser: false,
      name: publicDisplayName(matchedUser),
      userId: ownerId
    }
  }

  return { email: null, imageUrl: null, isCurrentUser: false, name: null, userId: null }
}

export function buildAiCollaborators(
  memberships: readonly AiCollaboratorMembership[],
  currentUser: AiCollaboratorCurrentUser | null | undefined,
  fallbackAgentName: string,
  ownerOverrides: Readonly<Record<string, string>> = {},
  nameOverrides: Readonly<Record<string, string>> = {}
): AiCollaboratorRow[] {
  return memberships.filter(isAiCollaboratorMembership).map(membership => {
    const publicUserData = membership.publicUserData
    const metadata = readAiCollaboratorMetadata(membership.publicMetadata)
    const key = membership.id ?? publicUserData?.userId ?? publicUserData?.identifier ?? metadata.agentName ?? 'agent'
    const agentEmail = text(publicUserData?.identifier) ?? ''
    const emailPrefix = agentEmail.includes('@') ? agentEmail.split('@')[0] : agentEmail
    const name =
      nameOverrides[key] ?? (metadata.agentName || text(publicUserData?.firstName) || emailPrefix || fallbackAgentName)
    const ownerId = key in ownerOverrides ? ownerOverrides[key] : metadata.ownerId

    return {
      agentEmail,
      agentUserId: text(publicUserData?.userId),
      imageUrl: text(publicUserData?.imageUrl),
      instanceId: metadata.instanceId,
      key,
      name,
      owner: resolveOwner(ownerId, memberships, currentUser)
    }
  })
}

export function filterAiCollaborators(
  rows: readonly AiCollaboratorRow[],
  searchTerm: string
): AiCollaboratorRow[] {
  const query = searchTerm.trim().toLowerCase()

  if (!query) {
    return [...rows]
  }

  return rows.filter(
    row => row.name.toLowerCase().includes(query) || row.agentEmail.toLowerCase().includes(query)
  )
}

export function paginateAiCollaborators(
  rows: readonly AiCollaboratorRow[],
  requestedPage: number,
  pageSize = AI_COLLABORATORS_PAGE_SIZE
): AiCollaboratorPage {
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize))
  const page = Math.min(Math.max(1, Math.trunc(requestedPage) || 1), totalPages)
  const startIndex = (page - 1) * pageSize
  const endIndex = Math.min(startIndex + pageSize, rows.length)

  return {
    endIndex,
    page,
    rows: rows.slice(startIndex, endIndex),
    startIndex,
    totalPages
  }
}

export function buildOwnerOptions(
  memberships: readonly AiCollaboratorMembership[]
): AiCollaboratorOwnerOption[] {
  const byId = new Map<string, AiCollaboratorOwnerOption>()

  for (const membership of memberships) {
    if (isAiCollaboratorMembership(membership)) {
      continue
    }

    const userId = text(membership.publicUserData?.userId)

    if (!userId || byId.has(userId)) {
      continue
    }

    const publicUserData = membership.publicUserData
    const email = text(publicUserData?.identifier) ?? ''
    const label = publicDisplayName(publicUserData) ?? (email || userId)

    byId.set(userId, {
      email,
      imageUrl: text(publicUserData?.imageUrl),
      label,
      userId
    })
  }

  return [...byId.values()].sort((left, right) => left.label.localeCompare(right.label))
}

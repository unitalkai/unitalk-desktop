import { describe, expect, it } from 'vitest'

import {
  buildAiCollaborators,
  buildOwnerOptions,
  filterAiCollaborators,
  isAiCollaboratorMembership,
  paginateAiCollaborators,
  readAiCollaboratorMetadata
} from './ai-collaborators-data'

const agentMembership = {
  id: 'mem_agent',
  publicMetadata: {
    hermesInstance: { agentName: 'Researcher', id: 'instance-1' },
    ownerId: 'user_owner'
  },
  publicUserData: {
    firstName: 'agent',
    identifier: 'researcher@unitalk.email',
    imageUrl: 'https://img/agent.png',
    userId: 'agent_user'
  },
  role: 'org:ai_collaborator'
}

const ownerMembership = {
  id: 'mem_owner',
  publicUserData: {
    firstName: 'Ada',
    identifier: 'ada@example.test',
    imageUrl: 'https://img/ada.png',
    lastName: 'Lovelace',
    userId: 'user_owner'
  },
  role: 'org:admin'
}

const otherMember = {
  id: 'mem_other',
  publicUserData: {
    firstName: 'Grace',
    identifier: 'grace@example.test',
    lastName: 'Hopper',
    userId: 'user_other'
  },
  role: 'org:member'
}

describe('isAiCollaboratorMembership', () => {
  it('matches only members with a @unitalk.email identifier', () => {
    expect(isAiCollaboratorMembership(agentMembership)).toBe(true)
    expect(
      isAiCollaboratorMembership({
        publicUserData: { identifier: 'atouchtprofile.unitalk@unitalk.email' }
      })
    ).toBe(true)
    expect(
      isAiCollaboratorMembership({
        publicUserData: { identifier: 'Researcher.UNITALK@UNITALK.EMAIL' }
      })
    ).toBe(true)
    expect(isAiCollaboratorMembership(ownerMembership)).toBe(false)
    expect(
      isAiCollaboratorMembership({
        publicUserData: { identifier: 'severine+zagagent@unitalk.ai' },
        role: 'org:ai_collaborator'
      })
    ).toBe(false)
    expect(isAiCollaboratorMembership({ role: 'org:ai_collaborator' })).toBe(false)
    expect(isAiCollaboratorMembership({ publicUserData: { firstName: 'Agent' } })).toBe(false)
  })
})

describe('readAiCollaboratorMetadata', () => {
  it('reads owner and hermes instance fields safely', () => {
    expect(readAiCollaboratorMetadata(agentMembership.publicMetadata)).toEqual({
      agentName: 'Researcher',
      instanceId: 'instance-1',
      ownerId: 'user_owner'
    })
    expect(readAiCollaboratorMetadata({ hermesInstance: 'bad', ownerId: 42 })).toEqual({
      agentName: null,
      instanceId: null,
      ownerId: null
    })
    expect(readAiCollaboratorMetadata(null)).toEqual({ agentName: null, instanceId: null, ownerId: null })
  })
})

describe('buildAiCollaborators', () => {
  it('builds rows with the agent name, email, instance and resolved owner', () => {
    const rows = buildAiCollaborators([ownerMembership, agentMembership, otherMember], null, 'AI Agent')

    expect(rows).toEqual([
      {
        agentEmail: 'researcher@unitalk.email',
        agentUserId: 'agent_user',
        imageUrl: 'https://img/agent.png',
        instanceId: 'instance-1',
        key: 'mem_agent',
        name: 'Researcher',
        owner: {
          email: 'ada@example.test',
          imageUrl: 'https://img/ada.png',
          isCurrentUser: false,
          name: 'Ada Lovelace',
          userId: 'user_owner'
        }
      }
    ])
  })

  it('marks the signed-in owner as You and falls back to No user when unresolved', () => {
    const current = buildAiCollaborators([ownerMembership, agentMembership], {
      email: 'ada@example.test',
      id: 'user_owner',
      imageUrl: null,
      name: 'Ada'
    }, 'AI Agent')

    expect(current[0].owner).toMatchObject({ isCurrentUser: true, name: 'Ada', userId: 'user_owner' })

    const missing = buildAiCollaborators(
      [{ ...agentMembership, publicMetadata: { ...agentMembership.publicMetadata, ownerId: 'user_gone' } }, ownerMembership],
      null,
      'AI Agent'
    )

    expect(missing[0].owner).toEqual({
      email: null,
      imageUrl: null,
      isCurrentUser: false,
      name: null,
      userId: null
    })
  })

  it('uses fallback names and applies owner overrides', () => {
    const rows = buildAiCollaborators(
      [
        {
          id: 'mem_fallback',
          publicMetadata: {},
          publicUserData: { identifier: 'helper@unitalk.email' },
          role: 'org:ai_collaborator'
        }
      ],
      null,
      'AI Agent',
      { mem_fallback: 'user_other' }
    )

    expect(rows[0].name).toBe('helper')
    expect(rows[0].owner).toMatchObject({ userId: null })

    const overridden = buildAiCollaborators(
      [ownerMembership, otherMember, agentMembership],
      null,
      'AI Agent',
      { mem_agent: 'user_other' }
    )

    expect(overridden[0].owner).toMatchObject({ name: 'Grace Hopper', userId: 'user_other' })
  })
})

describe('filterAiCollaborators and pagination', () => {
  const rows = Array.from({ length: 12 }, (_, index) => ({
    agentEmail: `agent${index}@unitalk.email`,
    agentUserId: `agent-${index}`,
    imageUrl: null,
    instanceId: `instance-${index}`,
    key: `mem-${index}`,
    name: index === 3 ? 'Designer' : `Worker ${index}`,
    owner: { email: null, imageUrl: null, isCurrentUser: false, name: null, userId: null }
  }))

  it('searches names and emails case-insensitively', () => {
    expect(filterAiCollaborators(rows, 'design').map(row => row.key)).toEqual(['mem-3'])
    expect(filterAiCollaborators(rows, 'AGENT11@').map(row => row.key)).toEqual(['mem-11'])
    expect(filterAiCollaborators(rows, '')).toHaveLength(12)
  })

  it('paginates ten rows and clamps out-of-range pages', () => {
    const first = paginateAiCollaborators(rows, 1)
    expect(first.page).toBe(1)
    expect(first.startIndex).toBe(0)
    expect(first.endIndex).toBe(10)
    expect(first.totalPages).toBe(2)
    expect(first.rows).toHaveLength(10)

    const last = paginateAiCollaborators(rows, 99)
    expect(last.page).toBe(2)
    expect(last.startIndex).toBe(10)
    expect(last.endIndex).toBe(12)
    expect(last.rows.map(row => row.key)).toEqual(['mem-10', 'mem-11'])
  })
})

describe('buildOwnerOptions', () => {
  it('lists human members only, deduplicated and sorted', () => {
    const options = buildOwnerOptions([
      agentMembership,
      otherMember,
      ownerMembership,
      { ...ownerMembership, id: 'duplicate' },
      { ...otherMember, id: 'no-user', publicUserData: { identifier: 'hidden@example.test' } }
    ])

    expect(options).toEqual([
      { email: 'ada@example.test', imageUrl: 'https://img/ada.png', label: 'Ada Lovelace', userId: 'user_owner' },
      { email: 'grace@example.test', imageUrl: null, label: 'Grace Hopper', userId: 'user_other' }
    ])
  })

  it('keeps users whose email contains agent but is not @unitalk.email', () => {
    const severine = {
      id: 'mem_severine',
      publicUserData: {
        firstName: 'Severine',
        identifier: 'severine+zagagent@unitalk.ai',
        userId: 'user_severine'
      },
      role: 'org:ai_collaborator'
    }

    expect(buildAiCollaborators([ownerMembership, severine], null, 'AI Agent')).toEqual([])
    expect(buildOwnerOptions([agentMembership, ownerMembership, severine])).toEqual([
      { email: 'ada@example.test', imageUrl: 'https://img/ada.png', label: 'Ada Lovelace', userId: 'user_owner' },
      { email: 'severine+zagagent@unitalk.ai', imageUrl: null, label: 'Severine', userId: 'user_severine' }
    ])
  })
})

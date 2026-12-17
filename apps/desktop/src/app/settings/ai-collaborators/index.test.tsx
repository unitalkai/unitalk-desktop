import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DISABLED_CLERK_SNAPSHOT, publishClerkSession } from '@/store/clerk-session'

const mocks = vi.hoisted(() => ({
  getClerkSessionToken: vi.fn(),
  notifyError: vi.fn()
}))

const clerk = vi.hoisted(() => ({
  memberships: {
    data: [] as unknown[],
    error: null as unknown,
    fetchNext: vi.fn(),
    hasNextPage: false,
    isFetching: false,
    isLoading: false,
    revalidate: vi.fn()
  },
  orgRole: 'org:admin' as null | string,
  user: null as null | {
    emailAddresses?: { emailAddress: string }[]
    fullName?: null | string
    id: string
    imageUrl?: string
    primaryEmailAddress?: { emailAddress?: string }
    username?: null | string
  }
}))

vi.mock('@clerk/react', () => ({
  useAuth: () => ({ orgRole: clerk.orgRole }),
  useOrganization: () => ({ memberships: clerk.memberships }),
  useUser: () => ({ user: clerk.user })
}))

vi.mock('@/lib/clerk-session', () => ({
  getClerkSessionToken: mocks.getClerkSessionToken
}))

vi.mock('@/store/notifications', () => ({
  notifyError: mocks.notifyError
}))

import { AiCollaboratorsSettings } from './index'

const owner = {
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

const grace = {
  id: 'mem_grace',
  publicUserData: {
    firstName: 'Grace',
    identifier: 'grace@example.test',
    lastName: 'Hopper',
    userId: 'user_other'
  },
  role: 'org:member'
}

const researcher = {
  id: 'mem_agent_1',
  publicMetadata: {
    hermesInstance: { agentName: 'Researcher', id: 'instance-1' },
    ownerId: 'user_owner'
  },
  publicUserData: {
    identifier: 'researcher@unitalk.email',
    imageUrl: 'https://img/agent.png',
    userId: 'agent_1'
  },
  role: 'org:ai_collaborator'
}

const writer = {
  id: 'mem_agent_2',
  publicMetadata: {
    hermesInstance: { agentName: 'Writer', id: 'instance-2' },
    ownerId: 'user_missing'
  },
  publicUserData: {
    identifier: 'writer@unitalk.email',
    userId: 'agent_2'
  },
  role: 'org:ai_collaborator'
}

function signIn(orgRole: null | string = 'org:admin') {
  publishClerkSession({
    ...DISABLED_CLERK_SNAPSHOT,
    activeOrganization: {
      id: 'org_1',
      imageUrl: null,
      membersCount: 3,
      name: 'Acme',
      role: 'org:admin',
      slug: 'acme'
    },
    enabled: true,
    orgRole,
    status: 'signed-in',
    user: {
      email: 'ada@example.test',
      emailVerified: true,
      fullName: 'Ada Lovelace',
      id: 'user_owner',
      imageUrl: null,
      username: 'ada'
    }
  })
}

function setMemberships(data: unknown[]) {
  clerk.memberships = {
    data,
    error: null,
    fetchNext: vi.fn(),
    hasNextPage: false,
    isFetching: false,
    isLoading: false,
    revalidate: vi.fn().mockResolvedValue(undefined)
  }
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json' },
    status
  })
}

if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = vi.fn()
}

beforeEach(() => {
  signIn()
  clerk.orgRole = 'org:admin'
  clerk.user = {
    emailAddresses: [{ emailAddress: 'ada@example.test' }],
    fullName: 'Ada Lovelace',
    id: 'user_owner',
    primaryEmailAddress: { emailAddress: 'ada@example.test' },
    username: 'ada'
  }
  setMemberships([owner, grace, researcher, writer])
  mocks.getClerkSessionToken.mockReset().mockResolvedValue('clerk-token')
  mocks.notifyError.mockReset()
})

afterEach(() => {
  cleanup()
  publishClerkSession({ ...DISABLED_CLERK_SNAPSHOT })
  vi.unstubAllGlobals()
})

describe('AiCollaboratorsSettings', () => {
  it('renders a three-column table with read-only owners for organization admins', () => {
    render(<AiCollaboratorsSettings />)

    expect(screen.getByRole('columnheader', { name: 'AI Collaborator' })).toBeTruthy()
    expect(screen.getByRole('columnheader', { name: 'Assigned' })).toBeTruthy()
    expect(screen.getByRole('columnheader', { name: 'Actions' })).toBeTruthy()
    expect(screen.getByText('Researcher')).toBeTruthy()
    expect(screen.getByText('researcher@unitalk.email')).toBeTruthy()
    expect(screen.getByText('You')).toBeTruthy()
    expect(screen.getByText('Writer')).toBeTruthy()
    expect(screen.getByText('No user')).toBeTruthy()
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('shows an admin-only state to non-admin members', () => {
    signIn('org:member')
    clerk.orgRole = 'org:member'
    render(<AiCollaboratorsSettings />)

    expect(screen.getByText('Organization admins only')).toBeTruthy()
    expect(screen.getByText('Only organization admins can manage AI Collaborators.')).toBeTruthy()
    expect(screen.queryByRole('columnheader', { name: 'AI Collaborator' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Configure/ })).toBeNull()
  })

  it('shows the owner as text with avatar until Configure is clicked', () => {
    render(<AiCollaboratorsSettings />)

    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.getByText('You')).toBeTruthy()
    const configureButtons = screen.getAllByRole('button', { name: /Configure/ })
    expect(configureButtons).toHaveLength(2)
    expect(configureButtons[0].getAttribute('aria-label')).toBe('Configure Researcher')
    expect(configureButtons[0].textContent).toBe('')
    expect(screen.queryByText('Configure')).toBeNull()

    fireEvent.click(configureButtons[0])

    expect(screen.getByLabelText('AI Collaborator name')).toBeTruthy()
    expect(screen.queryByText('researcher@unitalk.email')).toBeNull()
    const select = screen.getByRole('combobox', { name: 'Owner for Researcher' })
    expect(select.textContent).toContain('You')
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /Configure/ })[0]).toHaveProperty('disabled', true)
  })

  it('searches and paginates ten collaborators at a time', () => {
    const agents = Array.from({ length: 12 }, (_, index) => ({
      id: `mem_agent_${index}`,
      publicMetadata: {
        hermesInstance: { agentName: index === 3 ? 'Designer' : `Worker ${index}`, id: `instance-${index}` },
        ownerId: 'user_owner'
      },
      publicUserData: { identifier: `worker${index}@unitalk.email`, userId: `agent-${index}` },
      role: 'org:ai_collaborator'
    }))
    setMemberships([owner, ...agents])

    render(<AiCollaboratorsSettings />)

    expect(screen.getByText('Worker 0')).toBeTruthy()
    expect(screen.getByText('Worker 9')).toBeTruthy()
    expect(screen.queryByText('Worker 10')).toBeNull()
    expect(screen.getByText('Displaying 1 – 10 of 12')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(screen.getByText('Worker 10')).toBeTruthy()
    expect(screen.getByText('Worker 11')).toBeTruthy()
    expect(screen.queryByText('Worker 0')).toBeNull()
    expect(screen.getByText('Displaying 11 – 12 of 12')).toBeTruthy()

    fireEvent.change(screen.getByPlaceholderText('Search…'), { target: { value: 'design' } })
    expect(screen.getByText('Designer')).toBeTruthy()
    expect(screen.queryByText('Worker 11')).toBeNull()

    fireEvent.change(screen.getByPlaceholderText('Search…'), { target: { value: 'missing' } })
    expect(screen.getByText('No AI Collaborators found matching “missing”.')).toBeTruthy()
  })

  it('edits the name locally and persists an owner change on Save', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: true }))
    vi.stubGlobal('fetch', fetchMock)
    render(<AiCollaboratorsSettings />)

    fireEvent.click(screen.getAllByRole('button', { name: /Configure/ })[0])
    fireEvent.change(screen.getByLabelText('AI Collaborator name'), { target: { value: '  Senior   Researcher ' } })
    fireEvent.click(screen.getByRole('combobox', { name: 'Owner for Researcher' }))
    expect((await screen.findByRole('option', { name: /Grace Hopper/ })).textContent).toContain('grace@example.test')
    expect(screen.getByRole('option', { name: /Ada Lovelace/ }).textContent).toContain('ada@example.test')
    fireEvent.click(screen.getByRole('option', { name: /Grace Hopper/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe('https://unitalk.ai/api/collaborators')
    expect(init).toMatchObject({
      body: JSON.stringify({ id: 'instance-1', userId: 'user_other' }),
      headers: expect.objectContaining({ Authorization: 'Bearer clerk-token' }),
      method: 'PATCH'
    })
    await waitFor(() => expect(screen.getByText('Senior Researcher')).toBeTruthy())
    expect(screen.getByText('Grace Hopper')).toBeTruthy()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(clerk.memberships.revalidate).toHaveBeenCalledOnce()
    expect(mocks.notifyError).not.toHaveBeenCalled()
  })

  it('saves a name-only edit locally without calling the backend', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    render(<AiCollaboratorsSettings />)

    fireEvent.click(screen.getAllByRole('button', { name: /Configure/ })[0])
    fireEvent.change(screen.getByLabelText('AI Collaborator name'), { target: { value: 'Renamed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(screen.getByText('Renamed')).toBeTruthy()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('cancels an edit, disables other Configure buttons, and validates the name', () => {
    render(<AiCollaboratorsSettings />)

    fireEvent.click(screen.getAllByRole('button', { name: /Configure/ })[0])
    expect(screen.getAllByRole('button', { name: /Configure/ })[0]).toHaveProperty('disabled', true)

    const input = screen.getByLabelText('AI Collaborator name')
    fireEvent.change(input, { target: { value: '   ' } })
    expect(screen.getByText('Enter a name between 1 and 80 characters.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true)

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByText('Researcher')).toBeTruthy()
    expect(screen.getByText('researcher@unitalk.email')).toBeTruthy()
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('keeps edit mode and reports failures when saving the owner fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: 'Only organization administrators can assign agents' }, 403))
    vi.stubGlobal('fetch', fetchMock)
    render(<AiCollaboratorsSettings />)

    fireEvent.click(screen.getAllByRole('button', { name: /Configure/ })[0])
    fireEvent.click(screen.getByRole('combobox', { name: 'Owner for Researcher' }))
    fireEvent.click(await screen.findByRole('option', { name: /Grace Hopper/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(mocks.notifyError).toHaveBeenCalledOnce())
    expect(mocks.notifyError).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Only organization administrators can assign agents' }),
      'Couldn’t assign the owner'
    )
    expect(screen.getByRole('combobox', { name: 'Owner for Researcher' }).textContent).toContain('Grace Hopper')

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.getByText('You')).toBeTruthy()
  })

  it('renders a read-only row without Configure when the AI collaborator has no linked instance', () => {
    setMemberships([
      owner,
      {
        id: 'mem_agent_no_instance',
        publicMetadata: { ownerId: 'user_owner' },
        publicUserData: { identifier: 'orphan@unitalk.email', userId: 'agent_orphan' },
        role: 'org:ai_collaborator'
      }
    ])
    render(<AiCollaboratorsSettings />)

    expect(screen.getByText('orphan')).toBeTruthy()
    expect(screen.getByText('You')).toBeTruthy()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByRole('button', { name: /Configure/ })).toBeNull()
  })

  it('asks for an organization when none is active', () => {
    publishClerkSession({ ...DISABLED_CLERK_SNAPSHOT, enabled: true, status: 'signed-out' })
    render(<AiCollaboratorsSettings />)

    expect(screen.getByText('Select an organization to view AI Collaborators.')).toBeTruthy()
  })

  it('shows the empty state when the organization has no AI collaborators', () => {
    setMemberships([owner])
    render(<AiCollaboratorsSettings />)

    expect(screen.getByText('No AI Collaborators yet')).toBeTruthy()
  })
})

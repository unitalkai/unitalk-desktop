import { describe, expect, it, vi } from 'vitest'

import {
  AI_COLLABORATORS_VIEW,
  ORGANIZATION_MEMBERS_PATH,
  organizationNavGroup
} from './organization-nav'

const copy = {
  aiCollaborators: 'AI Collaborators',
  general: 'General info',
  members: 'Members',
  organization: 'Organization'
}

function build(
  openOrganizationProfile = vi.fn(),
  openAiCollaborators = vi.fn(),
  activeView?: Parameters<typeof organizationNavGroup>[0]['activeView'],
  showAiCollaborators = true
) {
  return {
    group: organizationNavGroup({
      activeView,
      copy,
      openAiCollaborators,
      openOrganizationProfile,
      showAiCollaborators
    }),
    openAiCollaborators,
    openOrganizationProfile
  }
}

describe('organizationNavGroup', () => {
  it('is a nav-only group that toggles its children', () => {
    const { group } = build()

    expect(group.label).toBe('Organization')
    expect(group.active).toBe(false)
    expect(group.toggleOnSelect).toBe(true)
    expect(group.children?.map(child => child.label)).toEqual(['General info', 'Members', 'AI Collaborators'])
  })

  it('opens the organization profile from General info', () => {
    const { group, openOrganizationProfile } = build()

    group.children?.[0].onSelect()

    expect(openOrganizationProfile).toHaveBeenCalledWith()
  })

  it('opens the members page from Members', () => {
    const { group, openOrganizationProfile } = build()

    group.children?.[1].onSelect()

    expect(openOrganizationProfile).toHaveBeenCalledWith(ORGANIZATION_MEMBERS_PATH)
    expect(ORGANIZATION_MEMBERS_PATH).toBe('/organization-members')
  })

  it('opens the AI Collaborators settings page from its child', () => {
    const { group, openAiCollaborators } = build()

    group.children?.[2].onSelect()

    expect(openAiCollaborators).toHaveBeenCalledOnce()
    expect(AI_COLLABORATORS_VIEW).toBe('ai-collaborators')
  })

  it('hides the AI Collaborators child for non-admin members', () => {
    const { group } = build(vi.fn(), vi.fn(), AI_COLLABORATORS_VIEW, false)

    expect(group.active).toBe(false)
    expect(group.children?.map(child => child.label)).toEqual(['General info', 'Members'])
  })

  it('marks the group and AI Collaborators child active on its settings page', () => {
    const { group } = build(vi.fn(), vi.fn(), AI_COLLABORATORS_VIEW)

    expect(group.active).toBe(true)
    expect(group.children?.map(child => child.active)).toEqual([false, false, true])
  })
})

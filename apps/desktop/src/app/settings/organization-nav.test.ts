import { describe, expect, it, vi } from 'vitest'

import { ORGANIZATION_MEMBERS_PATH, organizationNavGroup } from './organization-nav'

const copy = {
  general: 'General info',
  members: 'Members',
  organization: 'Organization'
}

function build(isActive = false) {
  const openOrganizationProfile = vi.fn()
  const openOrganizationSettings = vi.fn()
  return {
    group: organizationNavGroup({ copy, isActive, openOrganizationProfile, openOrganizationSettings }),
    openOrganizationProfile,
    openOrganizationSettings
  }
}

describe('organizationNavGroup', () => {
  it('is a nav-only group that toggles its two children', () => {
    const { group } = build()

    expect(group.label).toBe('Organization')
    expect(group.active).toBe(false)
    expect(group.toggleOnSelect).toBe(true)
    expect(group.children?.map(child => child.label)).toEqual(['General info', 'Members'])
  })

  it('navigates to native organization settings from General info', () => {
    const { group, openOrganizationProfile, openOrganizationSettings } = build()

    group.children?.[0].onSelect()

    expect(openOrganizationSettings).toHaveBeenCalledOnce()
    expect(openOrganizationProfile).not.toHaveBeenCalled()
  })

  it('selects General info when the organization route is active', () => {
    const { group } = build(true)

    expect(group.active).toBe(true)
    expect(group.children?.[0].active).toBe(true)
    expect(group.children?.[1].active).toBe(false)
  })

  it('opens the members page from Members', () => {
    const { group, openOrganizationProfile } = build()

    group.children?.[1].onSelect()

    expect(openOrganizationProfile).toHaveBeenCalledWith(ORGANIZATION_MEMBERS_PATH)
    expect(ORGANIZATION_MEMBERS_PATH).toBe('/organization-members')
  })
})

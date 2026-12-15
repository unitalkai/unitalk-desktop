import { describe, expect, it, vi } from 'vitest'

import { organizationNavGroup } from './organization-nav'

const copy = { general: 'General info', members: 'Members', organization: 'Organization' }
function build(view: 'organization' | 'members' | null = null) {
  const openOrganizationSettings = vi.fn()
  const openMembersSettings = vi.fn()
  return {
    group: organizationNavGroup({ copy, view, openOrganizationSettings, openMembersSettings }),
    openOrganizationSettings,
    openMembersSettings
  }
}

describe('organizationNavGroup', () => {
  it('navigates General info to the native organization page', () => {
    const { group, openOrganizationSettings } = build()
    group.children?.[0].onSelect()
    expect(openOrganizationSettings).toHaveBeenCalledOnce()
  })
  it('navigates Members to the native Members page', () => {
    const { group, openMembersSettings } = build()
    group.children?.[1].onSelect()
    expect(openMembersSettings).toHaveBeenCalledOnce()
  })
  it('highlights Members without marking General info active', () => {
    const { group } = build('members')
    expect(group.active).toBe(true)
    expect(group.children?.[0].active).toBe(false)
    expect(group.children?.[1].active).toBe(true)
  })
})

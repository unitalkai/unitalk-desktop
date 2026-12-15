import { Building2, SlidersHorizontal, Users } from '@/lib/icons'

import type { OverlayNavGroup } from '../overlays/overlay-split-layout'

interface OrganizationNavOptions {
  copy: { general: string; members: string; organization: string }
  view: 'organization' | 'members' | null
  openOrganizationSettings: () => void
  openMembersSettings: () => void
}

export function organizationNavGroup({
  copy,
  view,
  openOrganizationSettings,
  openMembersSettings
}: OrganizationNavOptions): OverlayNavGroup {
  return {
    active: view !== null,
    children: [
      {
        active: view === 'organization',
        icon: SlidersHorizontal,
        id: 'organization:general',
        label: copy.general,
        onSelect: openOrganizationSettings
      },
      {
        active: view === 'members',
        icon: Users,
        id: 'organization:members',
        label: copy.members,
        onSelect: openMembersSettings
      }
    ],
    icon: Building2,
    id: 'organization',
    label: copy.organization,
    onSelect: () => {},
    toggleOnSelect: true
  }
}

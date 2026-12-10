import { Building2, SlidersHorizontal, Users } from '@/lib/icons'

import type { OverlayNavGroup } from '../overlays/overlay-split-layout'

/** Clerk organization-profile sub-page for the Members entry. */
export const ORGANIZATION_MEMBERS_PATH = '/organization-members'

interface OrganizationNavCopy {
  general: string
  members: string
  organization: string
}

interface OrganizationNavOptions {
  copy: OrganizationNavCopy
  isActive: boolean
  openOrganizationSettings: () => void
  openOrganizationProfile: (startPath?: string) => void
}

/** General information is native; Members still opens Clerk's profile modal. */
export function organizationNavGroup({
  copy,
  isActive,
  openOrganizationSettings,
  openOrganizationProfile
}: OrganizationNavOptions): OverlayNavGroup {
  return {
    active: isActive,
    children: [
      {
        active: isActive,
        icon: SlidersHorizontal,
        id: 'organization:general',
        label: copy.general,
        onSelect: openOrganizationSettings
      },
      {
        active: false,
        icon: Users,
        id: 'organization:members',
        label: copy.members,
        onSelect: () => openOrganizationProfile(ORGANIZATION_MEMBERS_PATH)
      }
    ],
    icon: Building2,
    id: 'organization',
    label: copy.organization,
    onSelect: () => {},
    toggleOnSelect: true
  }
}

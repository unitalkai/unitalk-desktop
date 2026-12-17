import { Building2, Cpu, SlidersHorizontal, Users } from '@/lib/icons'

import type { OverlayNavGroup } from '../overlays/overlay-split-layout'

import type { SettingsView } from './types'

/** Clerk organization-profile sub-page for the Members entry. */
export const ORGANIZATION_MEMBERS_PATH = '/organization-members'
export const AI_COLLABORATORS_VIEW = 'ai-collaborators' as const

interface OrganizationNavCopy {
  aiCollaborators: string
  general: string
  members: string
  organization: string
}

interface OrganizationNavOptions {
  activeView?: SettingsView
  copy: OrganizationNavCopy
  openAiCollaborators?: () => void
  openOrganizationProfile: (startPath?: string) => void
  showAiCollaborators?: boolean
}

/**
 * Settings ▸ Organization: a nav group whose General info and Members children
 * open Clerk's organization-profile modal; AI Collaborators opens our own
 * settings page instead. The group is shown only while an organization is
 * active; see SettingsView.
 */
export function organizationNavGroup({
  activeView,
  copy,
  openAiCollaborators,
  openOrganizationProfile,
  showAiCollaborators = true
}: OrganizationNavOptions): OverlayNavGroup {
  const aiCollaboratorsActive = showAiCollaborators && activeView === AI_COLLABORATORS_VIEW
  const openAiCollaboratorsPage = openAiCollaborators ?? (() => undefined)

  return {
    active: aiCollaboratorsActive,
    children: [
      {
        active: false,
        icon: SlidersHorizontal,
        id: 'organization:general',
        label: copy.general,
        onSelect: () => openOrganizationProfile()
      },
      {
        active: false,
        icon: Users,
        id: 'organization:members',
        label: copy.members,
        onSelect: () => openOrganizationProfile(ORGANIZATION_MEMBERS_PATH)
      },
      ...(showAiCollaborators
        ? [
            {
              active: aiCollaboratorsActive,
              icon: Cpu,
              id: 'organization:ai-collaborators',
              label: copy.aiCollaborators,
              onSelect: openAiCollaboratorsPage
            }
          ]
        : [])
    ],
    icon: Building2,
    id: 'organization',
    label: copy.organization,
    onSelect: openAiCollaboratorsPage,
    toggleOnSelect: true
  }
}

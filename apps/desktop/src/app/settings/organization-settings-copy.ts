import { useI18n } from '@/i18n'

const en = {
  description: 'Manage your organization.',
  preview: 'Design preview: example data only. Organization management is not connected yet.',
  profile: 'Profile',
  profileDescription: 'Your organization’s name and image.',
  updateProfile: 'Update profile',
  domains: 'Verified domains',
  domainsDescription:
    'Allow users to join the organization automatically or request to join based on a verified email domain.',
  automatic: 'Automatic invitations',
  manageDomain: 'Manage domain',
  addDomain: 'Add domain',
  actions: 'Organization actions',
  leave: 'Leave organization',
  delete: 'Delete organization'
}

const fr: typeof en = {
  description: 'Gérez votre organisation.',
  preview: 'Aperçu du design : données d’exemple uniquement. La gestion de l’organisation n’est pas encore connectée.',
  profile: 'Profil',
  profileDescription: 'Le nom et l’image de votre organisation.',
  updateProfile: 'Modifier le profil',
  domains: 'Domaines vérifiés',
  domainsDescription:
    'Autorisez les utilisateurs à rejoindre automatiquement l’organisation ou à demander à la rejoindre selon leur domaine de messagerie vérifié.',
  automatic: 'Invitations automatiques',
  manageDomain: 'Gérer le domaine',
  addDomain: 'Ajouter un domaine',
  actions: 'Actions sur l’organisation',
  leave: 'Quitter l’organisation',
  delete: 'Supprimer l’organisation'
}

/** The static preview currently supports French and English. Other locales fall back to English. */
export function organizationSettingsCopy(locale: string): typeof en {
  return locale === 'fr' ? fr : en
}

export function useOrganizationSettingsCopy() {
  return organizationSettingsCopy(useI18n().locale)
}

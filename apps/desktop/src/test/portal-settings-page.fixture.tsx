import '@/styles.css'
import '@/app/redesign/tokens/index.css'
import '@/app/redesign/portal-floating.css'
import '@/app/redesign/portal-shell.css'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router'

import { PortalSettingsMenu } from '@/app/redesign/portal-settings-menu'
import { SettingsView } from '@/app/settings'
import { RootTooltipProvider } from '@/components/ui/tooltip'
import { I18nProvider } from '@/i18n/context'
import { DISABLED_CLERK_SNAPSHOT, publishClerkSession, registerClerkOrganizationProfileAction } from '@/store/clerk-session'
import { $shellChoice } from '@/store/shell-variant'

window.document.documentElement.dataset.shell = 'portal'
$shellChoice.set(true)
publishClerkSession({
  ...DISABLED_CLERK_SNAPSHOT,
  enabled: true,
  orgRole: 'org:admin',
  status: 'signed-in',
  activeOrganization: { id: 'org_1', imageUrl: null, membersCount: 1, name: 'Acme', role: 'org:admin', slug: 'acme' }
})
const organizationActions: (string | undefined)[] = []
registerClerkOrganizationProfileAction(path => organizationActions.push(path))
Object.assign(window, { organizationActions })

function Fixture() {
  const { pathname } = useLocation()

  return (
    <>
      <div style={{ bottom: 0, left: 0, position: 'fixed', width: 200 }}>
        <PortalSettingsMenu active={pathname === '/settings'} />
      </div>
      {pathname === '/settings' && (
        <div style={{ height: '100dvh', marginLeft: 200 }}>
          <SettingsView onClose={() => undefined} />
        </div>
      )}
    </>
  )
}

createRoot(window.document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter>
      <I18nProvider>
        <RootTooltipProvider>
          <Fixture />
        </RootTooltipProvider>
      </I18nProvider>
    </MemoryRouter>
  </QueryClientProvider>
)

import '@/styles.css'
import '@/app/redesign/tokens/index.css'
import '@/app/redesign/portal-floating.css'
import '@/app/redesign/portal-shell.css'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'

import { PortalSettingsMenu } from '@/app/redesign/portal-settings-menu'
import { RootTooltipProvider } from '@/components/ui/tooltip'
import { I18nProvider } from '@/i18n/context'

window.document.documentElement.dataset.shell = 'portal'

createRoot(window.document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter>
      <I18nProvider>
        <RootTooltipProvider>
          <div style={{ bottom: 0, left: 0, position: 'fixed', width: 200 }}>
            <PortalSettingsMenu active={false} />
          </div>
        </RootTooltipProvider>
      </I18nProvider>
    </MemoryRouter>
  </QueryClientProvider>
)

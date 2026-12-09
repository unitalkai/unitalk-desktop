import { useStore } from '@nanostores/react'
import { useLocation, useNavigate } from 'react-router'

import { Codicon } from '@/components/ui/codicon'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { $globalNavEffectiveWidth, globalNavProgress } from '@/store/global-nav'

import { SETTINGS_ROUTE } from '../routes'

import { $widthClass } from './breakpoints'

interface PortalSettingsMenuProps {
  active: boolean
}

/** The rail's Settings destination opens the full-page Settings home. */
export function PortalSettingsMenu({ active }: PortalSettingsMenuProps) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const width = useStore($globalNavEffectiveWidth)
  const compact = useStore($widthClass) === 'compact'
  const collapsed = globalNavProgress(width) === 0 || compact
  const params = new URLSearchParams(search)
  const onSettingsHome = pathname === SETTINGS_ROUTE && !params.get('tab') && !params.get('agentProfile')

  return (
    <Tip disabled={!collapsed} label={t.commandCenter.settings} placement="left-rail">
      <button
        aria-current={active ? 'page' : undefined}
        aria-label={t.commandCenter.settings}
        className="portal-nav-row"
        data-slot="global-nav-settings"
        onClick={() => {
          if (!onSettingsHome) {
            void navigate(SETTINGS_ROUTE)
          }
        }}
        type="button"
      >
        <span aria-hidden className="portal-nav-row-icon">
          <Codicon name="settings-gear" />
        </span>
        <span className="portal-nav-row-label">{t.commandCenter.settings}</span>
      </button>
    </Tip>
  )
}

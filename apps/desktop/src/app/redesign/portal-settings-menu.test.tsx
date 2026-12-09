import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, expect, it } from 'vitest'

import { RootTooltipProvider } from '@/components/ui/tooltip'
import { $globalNavCollapsed } from '@/store/global-nav'

import { $widthClass } from './breakpoints'
import { PortalSettingsMenu } from './portal-settings-menu'

function LocationProbe() {
  const { pathname, search } = useLocation()

  return <output>{`${pathname}${search}`}</output>
}

function mount(route = '/') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <RootTooltipProvider>
        <PortalSettingsMenu active={false} />
        <LocationProbe />
      </RootTooltipProvider>
    </MemoryRouter>
  )
}

afterEach(() => {
  cleanup()
  $globalNavCollapsed.set(false)
  $widthClass.set('wide')
})

it.each(['/', '/settings?tab=config:appearance', '/settings?agentProfile=research'])(
  'opens the Settings page from %s instead of a popover',
  route => {
    mount(route)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))

    expect(screen.getByRole('status').textContent).toBe('/settings')
    expect(screen.queryByRole('menu')).toBeNull()
  }
)

it('keeps the compact Settings trigger accessible', () => {
  $widthClass.set('compact')
  mount()

  expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy()
})

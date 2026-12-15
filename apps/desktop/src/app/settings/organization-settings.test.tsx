import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { $shellChoice } from '@/store/shell-variant'

import { OrganizationSettings } from './organization-settings'

afterEach(() => {
  cleanup()
  $shellChoice.set(null)
})

describe('Organization settings static preview', () => {
  it('clearly identifies the organization and domain as example data', () => {
    $shellChoice.set(true)
    render(<OrganizationSettings />)
    expect(screen.getByText(/example data/i)).toBeTruthy()
    expect(screen.getByText('Unitalk')).toBeTruthy()
    expect(screen.getByText('unitalk.ai')).toBeTruthy()
  })

  it('disables all management actions until the Clerk integration is ready', () => {
    $shellChoice.set(true)
    render(<OrganizationSettings />)
    for (const name of ['Update profile', 'Add domain', 'Manage domain', 'Leave organization', 'Delete organization']) {
      const button = screen.getByRole('button', { name }) as HTMLButtonElement
      expect(button.disabled).toBe(true)
    }
  })
})

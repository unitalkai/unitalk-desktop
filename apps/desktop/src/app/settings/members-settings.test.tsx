import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { $shellChoice } from '@/store/shell-variant'

import { MembersSettings } from './members-settings'

beforeEach(() => $shellChoice.set(true))
afterEach(() => {
  cleanup()
  $shellChoice.set(null)
})

describe('Members settings preview', () => {
  it('shows the four requested columns and makes example data explicit', () => {
    render(<MembersSettings />)
    expect(screen.getByText(/example data/i)).toBeTruthy()
    expect(screen.getAllByRole('columnheader').map(cell => cell.textContent)).toEqual([
      'User',
      'Assigned to',
      'Role',
      'Actions'
    ])
    expect(screen.getAllByText('Sophie Martin')).toHaveLength(2)
    expect(screen.getByText('Milo')).toBeTruthy()
  })

  it('offers Configure instead of a menu on the unconfigured collaborator', () => {
    render(<MembersSettings />)
    const row = screen.getByRole('row', { name: /not configured/i })
    expect(within(row).getByRole('button', { name: 'Configure' })).toBeTruthy()
    expect(within(row).queryByRole('button', { name: /actions/i })).toBeNull()
  })

  it('lets the user explore configuration without creating anything', () => {
    render(<MembersSettings />)
    fireEvent.click(screen.getByRole('button', { name: 'Configure' }))
    expect(screen.getByPlaceholderText('Enter a name…')).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Select a member' })).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Assign' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('keeps invitation and member-removal actions disabled in this preview', () => {
    render(<MembersSettings />)
    expect((screen.getByRole('button', { name: 'Invite' }) as HTMLButtonElement).disabled).toBe(true)
    for (const button of screen.getAllByRole('button', { name: /actions for/i })) {
      expect((button as HTMLButtonElement).disabled).toBe(true)
    }
  })
})

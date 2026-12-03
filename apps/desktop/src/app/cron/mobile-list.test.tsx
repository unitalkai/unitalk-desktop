// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type * as HermesApi from '@/hermes'
import type { CronJob } from '@/hermes'
import { setCronFocusJobId, setCronJobs } from '@/store/cron'

const getCronJobRuns = vi.fn()
const getCronJobs = vi.fn()
const getAutomationBlueprints = vi.fn()

vi.mock('@/hermes', async importOriginal => ({
  ...(await importOriginal<typeof HermesApi>()),
  getAutomationBlueprints: (profile?: string) => getAutomationBlueprints(profile),
  getCronDeliveryTargets: vi.fn(async () => ({ targets: [] })),
  getCronJobRuns: (jobId: string) => getCronJobRuns(jobId),
  getCronJobs: (profile?: string) => getCronJobs(profile)
}))

vi.mock('@/store/notifications', () => ({ notify: vi.fn(), notifyError: vi.fn() }))

const { CronView } = await import('./index')

const job: CronJob = {
  deliver: 'local',
  enabled: true,
  id: 'job-1',
  name: 'Status report',
  next_run_at: '2026-10-06T12:00:00Z',
  prompt: 'Prepare a status report',
  schedule: { expr: '*/5 * * * *', kind: 'cron' },
  schedule_display: 'Every 5 minutes',
  state: 'scheduled'
} as CronJob

const renderView = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  return render(
    <QueryClientProvider client={client}>
      <CronView onClose={() => {}} />
    </QueryClientProvider>
  )
}

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.releasePointerCapture ??= () => undefined
  Element.prototype.setPointerCapture ??= () => undefined
  HTMLElement.prototype.scrollIntoView ??= () => undefined
})

beforeEach(() => {
  // Match every media query, so the panel reads as a narrow window.
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      matches: true,
      media: query,
      removeEventListener: vi.fn(),
      removeListener: vi.fn()
    }))
  )
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  setCronJobs([job])
  setCronFocusJobId(null)
  getCronJobs.mockResolvedValue([job])
  getCronJobRuns.mockResolvedValue([])
  getAutomationBlueprints.mockResolvedValue({ blueprints: [] })
})

afterEach(() => {
  cleanup()
  setCronJobs([])
  setCronFocusJobId(null)
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('CronView narrow list drawer', () => {
  it('keeps the job list behind the header menu and closes it when a job is picked', async () => {
    renderView()

    // Closed by default: the list's search field is not mounted, only the
    // detail pane's copy of the job title is present.
    expect(screen.queryByPlaceholderText('Search cron jobs...')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Scheduled jobs' }))

    const drawer = await screen.findByRole('dialog')
    expect(within(drawer).getByRole('textbox', { name: 'Search cron jobs...' })).toBeTruthy()

    // The drawer is bounded by the modal card, not the viewport: both it and its
    // backdrop render inside the raised card.
    const card = drawer.closest('[data-glass-raised]')
    expect(card).not.toBeNull()
    expect(card?.querySelector('[data-slot="sheet-overlay"]')).not.toBeNull()

    fireEvent.click(within(drawer).getByText('Status report').closest('button') as HTMLElement)

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.queryByRole('textbox', { name: 'Search cron jobs...' })).toBeNull()
  })

  it('closes the drawer on Escape', async () => {
    renderView()

    fireEvent.click(screen.getByRole('button', { name: 'Scheduled jobs' }))
    const drawer = await screen.findByRole('dialog')

    fireEvent.keyDown(drawer, { key: 'Escape' })

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { openWebmail } from './webmail'

const pluginRest = vi.fn()

vi.mock('@/api/plugins', () => ({ pluginRest: (...args: unknown[]) => pluginRest(...args) }))
vi.mock('@/lib/platform', () => ({ isBrowserHostedDesktop: () => true }))
vi.mock('@/lib/external-link', () => ({ openExternalLink: vi.fn() }))

const status = { address: 'lola@unitalk.email', available: true, url: 'https://mail.unitalk.ai/' }

function fakeTab() {
  return { close: vi.fn(), location: { replace: vi.fn() }, opener: {} as unknown }
}

afterEach(() => {
  vi.restoreAllMocks()
  pluginRest.mockReset()
})

describe('openWebmail in the browser webapp', () => {
  it('opens the tab inside the click, then sends it to webmail once the session cookie is set', async () => {
    const tab = fakeTab()
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window)
    pluginRest.mockImplementation(async () => {
      expect(open).toHaveBeenCalledTimes(1)

      return { signed_in: true, url: status.url }
    })

    await openWebmail(status, 'default')

    expect(pluginRest).toHaveBeenCalledWith('unitalk-mailbox', '/webmail/session', { method: 'POST', scope: 'default' })
    expect(tab.opener).toBeNull()
    expect(tab.location.replace).toHaveBeenCalledWith(status.url)
  })

  it('closes the blank tab when the sign-in fails', async () => {
    const tab = fakeTab()
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window)
    pluginRest.mockRejectedValue(new Error('webmail_login_failed'))

    await expect(openWebmail(status, 'default')).rejects.toThrow('webmail_login_failed')

    expect(tab.close).toHaveBeenCalled()
    expect(tab.location.replace).not.toHaveBeenCalled()
  })
})

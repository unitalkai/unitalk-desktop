import { beforeEach, expect, it, vi } from 'vitest'

import { testDesktopSshConnection } from './ssh-connection-test'

const mocks = vi.hoisted(() => ({
  close: vi.fn(async () => undefined),
  open: vi.fn(async () => undefined),
  platform: vi.fn(async () => ({ os: 'Linux', arch: 'x64' })),
  locate: vi.fn(async () => '/usr/bin/hermes'),
  version: vi.fn(async () => '1.2.3'),
  supported: vi.fn(async () => true)
}))

vi.mock('./ssh-connection', () => ({
  createSshProbeConnection: () => ({ open: mocks.open, close: mocks.close }),
  redactSecrets: (message: string) => message
}))
vi.mock('./windows-remote-lifecycle', () => ({
  detectRemotePlatform: mocks.platform,
  inspectWindowsSupport: vi.fn()
}))
vi.mock('./remote-lifecycle', () => ({
  locateHermes: mocks.locate,
  probeHermesVersion: mocks.version,
  remoteSupportsSshOwnership: mocks.supported
}))

beforeEach(() => vi.clearAllMocks())

it('retries a timeout once and closes the probe', async () => {
  mocks.open.mockRejectedValueOnce({ kind: 'timeout' })
  const log = vi.fn()
  const result = await testDesktopSshConnection(
    { sshHost: 'example.com', sshUser: 'alice' },
    { budgets: {}, rememberLog: log, sshBinary: 'ssh' }
  )
  expect(result).toMatchObject({ reachable: true, host: 'alice@example.com', remoteHermesVersion: '1.2.3' })
  expect(mocks.open).toHaveBeenCalledTimes(2)
  expect(mocks.close).toHaveBeenCalledOnce()
  expect(log).toHaveBeenCalledOnce()
})

it('rejects an empty host without opening SSH', async () => {
  const result = await testDesktopSshConnection({}, { budgets: {}, rememberLog: vi.fn(), sshBinary: 'ssh' })
  expect(result).toMatchObject({ reachable: false, sshError: 'unreachable' })
  expect(mocks.open).not.toHaveBeenCalled()
})

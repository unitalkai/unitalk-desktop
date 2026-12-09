import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test, vi } from 'vitest'

const fixture = vi.hoisted(() => ({ sevenZip: '' }))

vi.mock('node:child_process', () => ({ spawnSync: vi.fn() }))
vi.mock('./prepared-native-deps.mjs', () => ({ readNativeInputs: () => '/prepared/native' }))
vi.mock('./prepared-packaging.mjs', () => ({
  readPackagingInputs: () => ({ electron: '/prepared/electron.zip', toolsets: { sevenZip: fixture.sevenZip } }),
}))

const { spawnSync } = await import('node:child_process')
const { probePreparedNative } = await import('./probe-prepared-native.mjs')

function probeWithElectronStartup(startupMs) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'native-startup-'))
  fixture.sevenZip = path.join(root, '7zip')
  fs.mkdirSync(path.join(fixture.sevenZip, 'bin'), { recursive: true })
  fs.writeFileSync(path.join(fixture.sevenZip, 'bin', '7za'), '')
  spawnSync.mockImplementation((_command, args, options) => {
    if (args[0] === 'x') return { status: 0 }
    if (options.timeout < startupMs) {
      return { status: null, error: Object.assign(new Error('ETIMEDOUT'), { code: 'ETIMEDOUT' }) }
    }
    return { status: 0, stdout: JSON.stringify({
      electron: 'fixture', node: 'fixture', platform: process.platform, arch: process.arch,
      marker: 'hermes-pty-fixture', exitCode: 0,
    }) }
  })
  try {
    return probePreparedNative({ source: root, nativeDeps: root, packaging: root, out: path.join(root, 'out') })
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
    spawnSync.mockReset()
  }
}

test('admits an Electron PTY probe after a slow cold start', () => {
  assert.equal(probeWithElectronStartup(47_000).exitCode, 0)
})

test('still refuses an Electron probe that never becomes ready', () => {
  assert.throws(() => probeWithElectronStartup(180_000), /ETIMEDOUT/)
})

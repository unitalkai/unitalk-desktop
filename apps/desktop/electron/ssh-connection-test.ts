import { normalizeSshConfig } from './connection-config'
import type { DesktopSshBudgets } from './desktop-ssh-budgets'
import * as remoteLifecycle from './remote-lifecycle'
import { createSshProbeConnection, redactSecrets } from './ssh-connection'
import { detectRemotePlatform, inspectWindowsSupport } from './windows-remote-lifecycle'

/** Probe the same SSH runtime that a desktop connection will actually use. */
export async function testDesktopSshConnection(
  input: any,
  options: { budgets: DesktopSshBudgets; rememberLog: (message: string) => void; sshBinary: string }
) {
  const sshConfig = normalizeSshConfig({
    mode: 'ssh',
    host: input.sshHost,
    user: input.sshUser,
    port: input.sshPort,
    keyPath: input.sshKeyPath,
    remoteHermesPath: input.sshRemoteHermesPath
  })

  if (!sshConfig) {
    return { reachable: false, sshError: 'unreachable', error: 'SSH host is required.' }
  }

  const ssh = createSshProbeConnection(
    { host: sshConfig.host, user: sshConfig.user, port: sshConfig.port, keyPath: sshConfig.keyPath },
    { rememberLog: options.rememberLog, sshBinary: options.sshBinary, ...options.budgets }
  )

  try {
    // A cold Windows host can time out once; authentication failures are verdicts.
    let attempt = 0
    for (;;) {
      try {
        await ssh.open()
        const platform: any = await detectRemotePlatform(ssh, sshConfig.remoteHermesPath || '')
        let hermesPath
        let hermesVersion
        let supported

        if (platform.os === 'Windows') {
          hermesPath = platform.hermesPath
          const inspection = await inspectWindowsSupport(ssh, platform)
          hermesVersion = inspection.version
          supported = inspection.supported
        } else {
          hermesPath = await remoteLifecycle.locateHermes(ssh, sshConfig.remoteHermesPath || '')
          hermesVersion = await remoteLifecycle.probeHermesVersion(ssh, hermesPath)
          supported = await remoteLifecycle.remoteSupportsSshOwnership(ssh, hermesPath)
        }

        if (!supported) {
          return {
            reachable: false,
            sshError: 'update-required',
            error: 'Update AI Collaborator on the remote host before connecting with Desktop SSH.'
          }
        }

        return {
          reachable: true,
          sshError: null,
          error: null,
          remotePlatform: `${platform.os}/${platform.arch}`,
          remoteHermesPath: hermesPath,
          remoteHermesVersion: hermesVersion,
          host: sshConfig.user ? `${sshConfig.user}@${sshConfig.host}` : sshConfig.host
        }
      } catch (error: any) {
        if (error?.kind === 'timeout' && attempt === 0) {
          attempt += 1
          options.rememberLog('[ssh] test probe timed out once; retrying')
          continue
        }
        throw error
      }
    }
  } catch (error: any) {
    return { reachable: false, sshError: error.kind || 'unknown', error: redactSecrets(String(error.message)) }
  } finally {
    try {
      await ssh.close()
    } catch {
      void 0
    }
  }
}

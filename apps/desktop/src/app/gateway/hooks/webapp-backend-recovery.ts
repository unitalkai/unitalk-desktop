import { isGatewayReauthRequired } from '@hermes/shared'

import type { HermesConnection } from '@/global'
import { translateNow } from '@/i18n'
import { WEBAPP_LAUNCH_REQUIRED } from '@/lib/browser-launch-session'
import { BrowserApiError, BrowserReauthRequiredError } from '@/lib/browser-transport'
import { failDesktopBoot } from '@/store/boot'
import { notify, RECOVERY_ACTIONS } from '@/store/notifications'
import { setSessionsLoading } from '@/store/session'

import { checkWebappBackendHealth, type WebappBackendHealth } from './webapp-backend-health'
import { type BootStage, isBrowserHostedServingBoot, isRetryableWebappMintError } from './webapp-boot-mint-retry'

/** Probe only the serving Webapp's transport failures, never sign-in or unrelated errors. */
export async function webappBootFailureHealth(
  connection: HermesConnection | null,
  stage: BootStage,
  error: unknown,
  signal: AbortSignal
): Promise<WebappBackendHealth | null> {
  const eligible =
    isBrowserHostedServingBoot(connection) &&
    !isGatewayReauthRequired(error) &&
    !(error instanceof BrowserReauthRequiredError) &&
    (((stage === 'minting' || stage === 'connected') &&
      (isRetryableWebappMintError(error, signal) || (error instanceof BrowserApiError && error.status >= 500))) ||
      stage === 'dialing')
  if (!eligible) {
    return null
  }
  return checkWebappBackendHealth(signal).catch(() => null)
}

export function finishWebappBootFailure(
  health: WebappBackendHealth | null,
  message: string,
  cancelled: boolean
): boolean {
  if (cancelled) {
    return true
  }
  if (!health) {
    return false
  }
  failDesktopBoot(
    health === 'reauth' ? WEBAPP_LAUNCH_REQUIRED : message,
    health === 'reauth' ? undefined : `webapp-backend-${health}`
  )
  setSessionsLoading(false)
  return true
}

/** A stale check must not warn after a reconnect or a switch to another gateway. */
export async function warnWebappBackendDisconnected(
  signal: AbortSignal,
  isCurrent: () => boolean,
  retry: () => void
): Promise<void> {
  try {
    const health = await checkWebappBackendHealth(signal)
    if (!isCurrent() || health === 'reauth') {
      return
    }
    const description = translateNow(
      health === 'healthy' ? 'boot.failure.webappBackendConnection' : 'boot.failure.webappBackendUnavailable'
    )
    notify({
      kind: 'warning',
      title: translateNow('boot.errors.gatewayConnectionLost'),
      message: `${description} ${translateNow('boot.failure.webappBackendSupport')} support@unitalk.ai.`,
      durationMs: 0,
      action: { label: translateNow('boot.errors.reconnectNow'), onClick: retry }
    })
  } catch {
    // Cancellation ends the check without presenting a stale warning.
  }
}

export function warnGatewayDisconnected(
  connection: HermesConnection | null,
  signal: AbortSignal,
  isCurrent: () => boolean,
  retry: () => void
): void {
  if (isBrowserHostedServingBoot(connection)) {
    void warnWebappBackendDisconnected(signal, isCurrent, retry)
    return
  }
  notify({
    kind: 'warning',
    title: translateNow('boot.errors.gatewayConnectionLost'),
    message: translateNow('boot.errors.gatewayConnectionLostDetail'),
    durationMs: 0,
    action: { label: translateNow('boot.errors.reconnectNow'), onClick: retry },
    secondaryAction: RECOVERY_ACTIONS.openGateways()
  })
}

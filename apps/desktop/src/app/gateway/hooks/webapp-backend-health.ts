import { isGatewayReauthRequired } from '@hermes/shared'

import {
  browserBootstrap,
  browserFetch,
  BrowserReauthRequiredError,
  BrowserTimeoutError
} from '@/lib/browser-transport'

export type WebappBackendHealth = 'healthy' | 'unavailable' | 'timeout' | 'reauth'

/** A status response is only healthy when both components explicitly report readiness. */
export async function checkWebappBackendHealth(signal: AbortSignal): Promise<WebappBackendHealth> {
  const bootstrap = browserBootstrap()
  if (!bootstrap) {
    return 'unavailable'
  }

  try {
    const { response, text } = await browserFetch(bootstrap, { path: '/api/status', signal, timeoutMs: 30_000 })
    if (!response.ok) {
      return 'unavailable'
    }
    const body: unknown = JSON.parse(text)
    if (!body || typeof body !== 'object' || !('components' in body)) {
      return 'unavailable'
    }
    const components = body.components as {
      dashboard?: { status?: unknown }
      gateway?: { status?: unknown; state?: unknown }
    } | null
    return components?.dashboard?.status === 'ok' &&
      components.gateway?.status === 'ok' &&
      components.gateway.state === 'running'
      ? 'healthy'
      : 'unavailable'
  } catch (error) {
    if (signal.aborted) {
      throw error
    }
    if (error instanceof BrowserReauthRequiredError || isGatewayReauthRequired(error)) {
      return 'reauth'
    }
    return error instanceof BrowserTimeoutError ? 'timeout' : 'unavailable'
  }
}


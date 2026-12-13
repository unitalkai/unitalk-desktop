// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { BrowserHostGlobals } from '@/lib/platform'

import { checkWebappBackendHealth } from './webapp-backend-health'

describe('Webapp backend health check', () => {
  beforeEach(() => {
    ;(window as Window & BrowserHostGlobals).__HERMES_AUTH_REQUIRED__ = true
    ;(window as Window & BrowserHostGlobals).__HERMES_BASE_PATH__ = '/instance'
    vi.useFakeTimers()
  })

  afterEach(() => {
    delete (window as Window & BrowserHostGlobals).__HERMES_AUTH_REQUIRED__
    delete (window as Window & BrowserHostGlobals).__HERMES_BASE_PATH__
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('aborts the status request after exactly 30 seconds and respects the base path', async () => {
    let requestSignal: AbortSignal | null | undefined
    const fetchMock = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
      requestSignal = init?.signal
      return new Promise<Response>((_resolve, reject) => {
        requestSignal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    const result = checkWebappBackendHealth(new AbortController().signal)

    expect(String(fetchMock.mock.calls[0][0])).toContain('/instance/api/status')
    await vi.advanceTimersByTimeAsync(29_999)
    expect(requestSignal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(requestSignal?.aborted).toBe(true)
    expect(await result).toBe('timeout')
  })

  it.each([
    ['invalid JSON', '{bad', 200],
    ['HTTP 502', 'Bad Gateway', 502],
    ['missing health fields', '{}', 200]
  ])('treats %s as unavailable, not healthy', async (_label, body, status) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status })))
    expect(await checkWebappBackendHealth(new AbortController().signal)).toBe('unavailable')
  })

  it('cancels an in-flight check when the caller is cancelled', async () => {
    vi.stubGlobal('fetch', vi.fn((_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })
      })
    ))
    const controller = new AbortController()
    const result = checkWebappBackendHealth(controller.signal)
    controller.abort()
    await expect(result).rejects.toThrow()
  })
})

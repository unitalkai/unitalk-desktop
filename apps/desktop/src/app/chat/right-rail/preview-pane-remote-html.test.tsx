import { act, cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { PreviewPane } from './preview-pane'

afterEach(() => {
  cleanup()
  delete globalThis.document.documentElement.dataset.hermesDesktopHost
  vi.restoreAllMocks()
})

it('runs self-contained remote pages only inside a restricted, opaque child document', async () => {
  globalThis.document.documentElement.dataset.hermesDesktopHost = 'browser'
  const postMessage = vi.fn()
  vi.spyOn(HTMLIFrameElement.prototype, 'contentWindow', 'get').mockReturnValue({ postMessage } as unknown as Window)
  const markup = `<button onclick="this.textContent='Mobile'">Web</button><script>document.title='Ready'</script>`
  const target = {
    dataUrl: `data:text/html;base64,${btoa(markup)}`,
    kind: 'file' as const,
    label: 'tabs.html',
    path: '/srv/tabs.html',
    previewKind: 'html' as const,
    source: '/srv/tabs.html',
    url: 'file:///srv/tabs.html'
  }
  const rendered = render(<PreviewPane target={target} />)
  const frame = rendered.container.querySelector('iframe')!
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
  expect(frame.src).toContain('/assets/webapp-preview.html')
  const message = postMessage.mock.lastCall?.[0]
  expect(message).toMatchObject({ type: 'hermes-preview-document', scripts: true })
  const shell = new DOMParser().parseFromString(message.html, 'text/html')
  const child = shell.querySelector('iframe')!
  expect(child.getAttribute('sandbox')).toBe('allow-scripts')
  expect(child.srcdoc).toContain(markup)
  expect(shell.querySelector('base')?.getAttribute('href')).toBe('about:srcdoc')
  expect(shell.querySelector('script,button')).toBeNull()
  expect(shell.querySelector('meta[http-equiv]')?.getAttribute('content')).toContain("frame-src 'none'")
  expect(shell.querySelector('meta[http-equiv]')?.getAttribute('content')).toContain("default-src 'none'")
  await act(async () =>
    rendered.rerender(<PreviewPane target={{ ...target, dataUrl: `data:text/html;base64,${btoa('<p>New</p>')}` }} />)
  )
  expect(postMessage.mock.lastCall?.[0]).toMatchObject({ type: 'hermes-preview-document', scripts: false })
  expect(postMessage.mock.lastCall?.[0].html).not.toContain('Mobile')
})

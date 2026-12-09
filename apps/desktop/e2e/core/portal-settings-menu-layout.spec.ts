import { fileURLToPath } from 'node:url'

import { type Browser, chromium, expect, test } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'

const desktopRoot = fileURLToPath(new URL('../..', import.meta.url))
let server: ViteDevServer
let browser: Browser
let url: string

test.beforeAll(async () => {
  server = await createServer({
    cacheDir: `${desktopRoot}/node_modules/.cache/portal-settings-menu`,
    configFile: `${desktopRoot}/vite.config.ts`,
    root: desktopRoot,
    server: { host: '127.0.0.1', port: 0, strictPort: false },
    plugins: [{
      name: 'portal-settings-menu-fixture',
      configureServer(vite) {
        vite.middlewares.use('/portal-settings-menu-test', async (_request, response, next) => {
          try {
            response.setHeader('Content-Type', 'text/html')
            response.end(await vite.transformIndexHtml(
              '/portal-settings-menu-test',
              '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/src/test/portal-settings-menu.fixture.tsx"></script></body></html>'
            ))
          } catch (error) {
            next(error)
          }
        })
      }
    }]
  })
  await server.listen()
  url = `${server.resolvedUrls!.local[0]}portal-settings-menu-test`
  browser = await chromium.launch({ executablePath: process.env.HERMES_E2E_CHROMIUM || undefined })
})

test.afterAll(async () => {
  await browser?.close()
  await server?.close()
})

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1000, height: 320 },
  { width: 360, height: 640 }
]) {
  test(`the settings menu lays out distinct rows at ${viewport.width}×${viewport.height}`, async () => {
    const context = await browser.newContext({ viewport })
    const page = await context.newPage()
    try {
      await page.goto(url)
      await page.getByRole('button', { name: 'Settings' }).click()
      const menu = page.getByRole('menu', { name: 'Settings' })
      await expect(menu).toBeVisible()
      const layout = await menu.evaluate(element => {
        const popup = element.closest('[data-slot="portal-settings-menu"]')!.getBoundingClientRect()
        const rows = [...element.querySelectorAll<HTMLElement>('[role="menuitem"]')].map(row => {
          const box = row.getBoundingClientRect()
          return { height: box.height, left: box.left, right: box.right, top: box.top }
        })
        return { popup: { height: popup.height, left: popup.left, right: popup.right, top: popup.top }, rows }
      })

      expect(layout.popup.right - layout.popup.left).toBeLessThanOrEqual(320)
      expect(layout.popup.left).toBeGreaterThanOrEqual(0)
      expect(layout.popup.right).toBeLessThanOrEqual(viewport.width)
      expect(layout.popup.top).toBeGreaterThanOrEqual(0)
      expect(layout.popup.height).toBeLessThanOrEqual(viewport.height)
      expect(layout.rows.length).toBeGreaterThan(4)
      for (const [index, row] of layout.rows.entries()) {
        expect(row.height).toBeGreaterThanOrEqual(28)
        expect(row.left).toBeGreaterThanOrEqual(layout.popup.left)
        expect(row.right).toBeLessThanOrEqual(layout.popup.right)
        if (index > 0) {
          expect(row.top).toBeGreaterThan(layout.rows[index - 1].top)
        }
      }
      const first = menu.getByRole('menuitem').first()
      const last = menu.getByRole('menuitem', { name: 'Documentation' })
      await first.focus()
      await first.press('End')
      await expect(last).toBeFocused()
      await expect(last).toBeInViewport()
    } finally {
      await context.close()
    }
  })
}

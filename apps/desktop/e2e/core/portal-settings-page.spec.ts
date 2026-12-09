import { fileURLToPath } from 'node:url'

import { type Browser, chromium, expect, test } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'

const desktopRoot = fileURLToPath(new URL('../..', import.meta.url))
let server: ViteDevServer
let browser: Browser
let url: string

test.beforeAll(async () => {
  server = await createServer({
    cacheDir: `${desktopRoot}/node_modules/.cache/portal-settings-page`,
    configFile: `${desktopRoot}/vite.config.ts`,
    root: desktopRoot,
    server: { host: '127.0.0.1', port: 0, strictPort: false },
    plugins: [{
      name: 'portal-settings-page-fixture',
      configureServer(vite) {
        vite.middlewares.use('/portal-settings-page-test', async (_request, response, next) => {
          try {
            response.setHeader('Content-Type', 'text/html')
            response.end(await vite.transformIndexHtml(
              '/portal-settings-page-test',
              '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/src/test/portal-settings-page.fixture.tsx"></script></body></html>'
            ))
          } catch (error) {
            next(error)
          }
        })
      }
    }]
  })
  await server.listen()
  url = `${server.resolvedUrls!.local[0]}portal-settings-page-test`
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
  test(`Settings opens as a page at ${viewport.width}×${viewport.height}`, async () => {
    const context = await browser.newContext({ viewport })
    const page = await context.newPage()
    try {
      await page.goto(url)
      await page.getByRole('button', { name: 'Settings' }).click()
      await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
      await expect(page.getByRole('menu')).toHaveCount(0)
      const home = page.getByTestId('settings-home')
      for (const label of ['AI Collaborator', 'AI Collaborator settings', 'Organization', 'Members', 'AI usage', 'Buy credits', 'Payment & Invoices', 'Plans']) {
        await expect(home.getByRole('button', { name: label, exact: true })).toBeAttached()
      }
      await home.getByRole('button', { name: 'Members', exact: true }).click()
      await expect.poll(() => page.evaluate(() => (window as unknown as { organizationActions: string[] }).organizationActions)).toEqual(['/organization-members'])
      await home.getByRole('button', { name: 'Buy credits', exact: true }).click()
      await expect(page.getByRole('dialog', { name: 'Buy AI credits' })).toBeVisible()
    } finally {
      await context.close()
    }
  })
}

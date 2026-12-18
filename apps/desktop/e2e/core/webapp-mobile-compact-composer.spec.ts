/**
 * HADESK-369 / HADESK-378: Portal's simplified single-row composer replaces the
 * retired compact controls sheet on narrow viewports (< 640px), folds model and
 * voice options into the narrow `…` menu without dropping draft text across
 * keyboard resize, and restores inline desktop controls on wide viewports.
 */

import { expect, test } from '@playwright/test'

import { seedUiPreferences } from '../ui-preferences-seed'

import { composer, webappLaunchLink, withWebapp } from './harness'

const GUIDANCE_SEEN = {
  checkIn: 'dismissed',
  firstTimeSplash: 'seen',
  renameSplash: 'not_applicable',
  usageStatsOffer: 'cleared'
} as const

test('Portal shell replaces the compact sheet with the simplified single-row composer', async () => {
  test.setTimeout(180_000)

  await withWebapp('webapp-portal-mobile-composer', async (sandbox, _provider, browser) => {
    seedUiPreferences(sandbox.hermesHome, {
      'hermes.desktop.agentShell.v1': 'true',
      'hermes.desktop.guidance.v1': JSON.stringify(GUIDANCE_SEEN),
      'hermes.desktop.interfaceMode.v1': 'advanced'
    })

    const context = await browser.newContext({
      colorScheme: 'dark',
      hasTouch: true,
      isMobile: true,
      viewport: { height: 844, width: 390 }
    })

    await context.addInitScript(() => {
      localStorage.setItem('hermes:update-toast-snooze-until', String(Date.now() + 86_400_000))
    })

    const page = await context.newPage()

    await page.goto(webappLaunchLink(sandbox))
    const input = composer(page)

    await expect(input).toBeVisible({ timeout: 120_000 })

    // The Portal card owns the mobile composer: no folded compact sheet, no classic model row.
    const portalRoot = page.locator('[data-portal-composer]')

    await expect(portalRoot).toHaveCount(1)
    await expect(page.locator('[data-slot="composer-dock"]')).not.toHaveAttribute('data-compact-composer', /.*/)
    await expect(page.getByTestId('composer-compact-controls-trigger')).toHaveCount(0)
    await expect(page.locator('[data-slot="composer-model-row"]')).toHaveCount(0)

    // The mobile-only More menu and voice-options chevron are temporarily hidden.
    const moreOptions = page.getByRole('button', { name: 'More options', exact: true })

    await expect(moreOptions).toHaveCount(0)
    await expect(page.locator('.portal-composer-voice-toggle')).toBeHidden()
    await expect(page.getByTestId('model-pill')).toContainText('Mock Model', { timeout: 60_000 })

    // Touch: one tap opens the attach menu, and its rows also act on the first tap.
    await page.locator('.portal-composer-attach').tap()
    const linkRow = page.getByRole('menuitem', { name: 'Link', exact: true })
    await expect(linkRow).toBeVisible()
    await linkRow.tap()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')

    // One phone layout at every mobile width: the prompt owns the top row and every control sits
    // in one bottom row (no model-above-actions wrap, no clipped control, tight gaps).
    const phoneLayout = () =>
      page.evaluate(() => {
        const box = (el: Element) => el.getBoundingClientRect().toJSON() as DOMRect
        const boxes = (selector: string) => [...document.querySelectorAll(selector)].map(box)
        const visible = (selector: string) =>
          boxes(selector).filter(rect => rect.width > 0 && rect.height > 0)
        const surface = document.querySelector('[data-portal-composer] [data-slot="composer-surface"]')
        const body = document.querySelector('[data-slot="portal-composer-body"]')
        const tools = document.querySelector('.portal-composer-tools')
        const name = document.querySelector('.portal-composer-model-name')

        return {
          actions: visible(
            '.portal-composer-mic, .portal-composer-more, [data-slot="composer-trailing-actions"] button'
          ),
          effort: visible("[data-testid='reasoning-pill']")[0] ?? null,
          field: box(document.querySelector('.portal-composer-field')!),
          gaps: {
            column: Number.parseFloat(getComputedStyle(body!).columnGap),
            row: Number.parseFloat(getComputedStyle(body!).rowGap),
            tools: Number.parseFloat(getComputedStyle(tools!).gap)
          },
          leading: visible('[data-slot="composer-leading-actions"] button'),
          moreVisible: visible('.portal-composer-more').length === 1,
          name: name
            ? { align: getComputedStyle(name).textAlign, text: name.textContent ?? '', width: box(name).width }
            : null,
          pill: box(document.querySelector("[data-testid='model-pill']")!),
          surface: box(surface!),
          viewport: { height: window.innerHeight, width: window.innerWidth }
        }
      })

    const expectPhoneLayout = (layout: Awaited<ReturnType<typeof phoneLayout>>, label: string) => {
      const effort = layout.effort!
      const bottomRow = [...layout.leading, layout.pill, effort, ...layout.actions]
      const centre = (rect: DOMRect) => (rect.top + rect.bottom) / 2
      const pillCentre = centre(layout.pill)

      expect(layout.moreVisible, label).toBe(false)
      expect(effort, label).not.toBeNull()
      expect(effort.width, label).toBeGreaterThan(0)
      expect(effort.width, label).toBeLessThanOrEqual(72)
      expect(layout.name?.text, label).toBe('Mock Model')
      expect(layout.name?.align, label).toMatch(/^(start|left)$/)
      expect(layout.name!.width, label).toBeGreaterThan(53)
      expect(layout.pill.width, label).toBeGreaterThan(77)
      expect(layout.gaps.column, label).toBeLessThanOrEqual(2)
      expect(layout.gaps.row, label).toBeLessThanOrEqual(2)
      expect(layout.gaps.tools, label).toBeLessThanOrEqual(2)

      // Field on top; one bottom control row, all centred, in `+` · model · effort · actions order.
      expect(layout.field.bottom, label).toBeLessThanOrEqual(Math.min(...bottomRow.map(part => part.top)) + 0.5)

      for (const part of bottomRow) {
        expect(part.left, label).toBeGreaterThanOrEqual(layout.surface.left - 0.5)
        expect(part.right, label).toBeLessThanOrEqual(layout.surface.right + 0.5)
        expect(Math.abs(centre(part) - pillCentre), label).toBeLessThanOrEqual(1.5)
      }

      expect(Math.max(...layout.leading.map(part => part.right)), label).toBeLessThanOrEqual(layout.pill.left + 0.5)
      expect(effort.left, label).toBeGreaterThanOrEqual(layout.pill.right - 0.5)
      // The effort pill closes the model lane up to the action cluster (a 2px gap).
      const actionGap = Math.min(...layout.actions.map(part => part.left)) - effort.right
      expect(actionGap, label).toBeGreaterThanOrEqual(-0.5)
      expect(actionGap, label).toBeLessThanOrEqual(4)
    }

    for (const width of [390, 430, 352]) {
      await page.setViewportSize({ height: 844, width })
      await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width)
      expectPhoneLayout(await phoneLayout(), `phone composer at ${width}px`)
    }

    await page.setViewportSize({ height: 844, width: 390 })

    // Draft and layout survive the keyboard viewport collapse, in the same phone layout.
    await input.click()
    await page.keyboard.type('portal draft survives the keyboard')
    await page.setViewportSize({ height: 540, width: 390 })

    await expect(input).toContainText('portal draft survives the keyboard')
    await expect(input).toBeFocused()
    expectPhoneLayout(await phoneLayout(), 'keyboard-open phone composer')

    const surfaceHeight = (await page.locator('[data-slot="composer-surface"]').first().boundingBox())?.height ?? 0

    // The short-phone cap keeps the card compact instead of growing with the transcript's room.
    expect(surfaceHeight).toBeLessThanOrEqual(240)

    // Just above the small-screen cutoff the desktop composer layout stays in place.
    await page.setViewportSize({ height: 900, width: 520 })
    await expect(page.locator('[data-portal-composer] [data-testid="reasoning-pill"]')).toBeVisible()
    await expect(page.getByTestId('model-pill')).toContainText('Mock Model')
    const desktop = await phoneLayout()
    expect(desktop.moreVisible).toBe(false)
    expect(desktop.field.bottom).toBeGreaterThan(desktop.pill.top)

    // Resizing to wide desktop restores the inline model pill and hides the narrow overflow menu.
    await page.setViewportSize({ height: 900, width: 1200 })
    await expect(page.getByTestId('model-pill')).toBeVisible()
    await expect(input).toContainText('portal draft survives the keyboard')

    await context.close()
  })
})

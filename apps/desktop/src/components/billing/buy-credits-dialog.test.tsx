// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import { BuyCreditsDialog } from './buy-credits-dialog'

function renderDialog(locale = 'en') {
  const onOpenChange = vi.fn()
  const onOpenUrl = vi.fn()

  render(
    <I18nProvider configClient={null} initialLocale={locale}>
      <BuyCreditsDialog onOpenChange={onOpenChange} onOpenUrl={onOpenUrl} open />
    </I18nProvider>
  )

  return { onOpenChange, onOpenUrl }
}

const price = () => screen.getByText((_, element) => element?.getAttribute('data-slot') === 'buy-credits-price')
const options = () => screen.getAllByRole('button', { name: /credits/i }).filter(button => button.dataset.slot === 'buy-credits-option')
const cardText = (card: HTMLElement) =>
  [...card.children].map(child => child.textContent?.replace(/\s+/g, ' ')).join(' ')

describe('BuyCreditsDialog', () => {
  it('opens on the 10 € preset and offers 500 € instead of 5 €', () => {
    renderDialog('de')

    expect(price().textContent?.replace(/\s+/g, ' ')).toBe('10,00 €')

    const presets = options()

    expect(presets.map(cardText)).toEqual([
      '10,00 € 5.000 KI-Credits',
      '25,00 € 12.500 KI-Credits',
      '50,00 € 25.000 KI-Credits',
      '100,00 € 50.000 KI-Credits',
      '250,00 € 125.000 KI-Credits',
      '500,00 € 250.000 KI-Credits'
    ])
  })

  it('translates the popup and its locale-formatted custom placeholder', () => {
    renderDialog('de')

    expect(screen.getByRole('dialog', { name: 'KI-Credits kaufen' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Details anzeigen' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Benutzerdefiniert' }))

    expect(screen.getByRole('spinbutton', { name: 'Eigener Credit-Betrag' }).getAttribute('placeholder')).toBe(
      'Betrag eingeben (5 – 9.000)'
    )
    expect(screen.getByRole('button', { name: 'Credits kaufen' })).toBeTruthy()
  })

  it('checks out the default 10 € amount', () => {
    const { onOpenChange, onOpenUrl } = renderDialog('en')

    fireEvent.click(screen.getByRole('button', { name: 'Buy credits' }))

    expect(onOpenUrl).toHaveBeenCalledWith('https://unitalk.ai/api/checkout/credits?amount=10')
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

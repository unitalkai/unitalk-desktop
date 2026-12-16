import { useEffect, useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useI18n } from '@/i18n'
import { cn } from '@/lib/utils'

// Unitalk Cloud owns the checkout flow, so the Desktop just builds the checkout
// URL (with the user's chosen amount) and hands it to the host's external
// opener. Shared by the titlebar user panel and Settings > Billing > Buy credits
// so both surfaces show the exact same popup.
const CHECKOUT_URL = 'https://unitalk.ai/api/checkout/credits'
const CREDITS_DETAILS_URL = 'https://unitalk.ai/credits'
const CREDITS_PER_EURO = 500
const DEFAULT_AMOUNT = 10
const MAX_CUSTOM_AMOUNT = 9000
const MIN_CUSTOM_AMOUNT = 5
const PRESET_AMOUNTS = [10, 25, 50, 100, 250, 500]

const clampAmount = (value: number | string) => {
  const parsed = Number(value)

  if (!Number.isFinite(parsed)) {
    return MIN_CUSTOM_AMOUNT
  }

  return Math.min(MAX_CUSTOM_AMOUNT, Math.max(MIN_CUSTOM_AMOUNT, parsed))
}

interface BuyCreditsDialogProps {
  onOpenChange: (open: boolean) => void
  onOpenUrl: (url: string) => void
  open: boolean
}

export function BuyCreditsDialog({ onOpenChange, onOpenUrl, open }: BuyCreditsDialogProps) {
  const { locale, t } = useI18n()
  const copy = t.settings.billing.buyCredits
  const [amount, setAmount] = useState(DEFAULT_AMOUNT)
  const [custom, setCustom] = useState(false)
  const [draft, setDraft] = useState(String(DEFAULT_AMOUNT))

  const { formatCredits, formatEuro, formatNumber } = useMemo(() => {
    const numberFormat = new Intl.NumberFormat(locale)
    const euroFormat = new Intl.NumberFormat(locale, { currency: 'EUR', style: 'currency' })

    return {
      formatCredits: (value: number) => numberFormat.format(value * CREDITS_PER_EURO),
      formatEuro: (value: number) => euroFormat.format(value),
      formatNumber: (value: number) => numberFormat.format(value)
    }
  }, [locale])

  useEffect(() => {
    if (open) {
      return
    }

    setAmount(DEFAULT_AMOUNT)
    setCustom(false)
    setDraft(String(DEFAULT_AMOUNT))
  }, [open])

  const effectiveAmount = custom ? clampAmount(draft) : amount

  const choosePreset = (value: number) => {
    setAmount(value)
    setCustom(false)
  }

  const startCustom = () => {
    setDraft(String(amount))
    setCustom(true)
  }

  const blurCustom = () => {
    const next = clampAmount(draft)

    setAmount(next)
    setDraft(String(next))
  }

  const buy = () => {
    const referral = (window as { promotekit_referral?: unknown }).promotekit_referral
    const refCode = typeof referral === 'string' ? `&refCode=${encodeURIComponent(referral)}` : ''

    onOpenUrl(`${CHECKOUT_URL}?amount=${encodeURIComponent(effectiveAmount)}${refCode}`)
    onOpenChange(false)
  }

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent>
        <DialogHeader className="items-center">
          <div
            className="mb-1 grid size-16 place-items-center rounded-full border border-primary/20 bg-primary/10 text-primary"
            data-slot="buy-credits-logo"
          >
            <Codicon name="zap" size="2rem" />
          </div>
          <DialogTitle className="w-full text-center">{copy.dialogTitle}</DialogTitle>
          <DialogDescription className="text-center">
            {copy.dialogDescription}{' '}
            <button
              className="cursor-pointer text-primary hover:underline"
              data-slot="buy-credits-details"
              onClick={() => onOpenUrl(CREDITS_DETAILS_URL)}
              type="button"
            >
              {copy.viewDetails}
            </button>
          </DialogDescription>
        </DialogHeader>
        <div className="my-2 text-center text-3xl font-semibold text-primary" data-slot="buy-credits-price">
          {formatEuro(effectiveAmount)}
        </div>
        <div className="grid grid-cols-3 gap-2.5">
          {PRESET_AMOUNTS.map(value => (
            <button
              aria-pressed={!custom && amount === value}
              className={cn(
                'flex w-full flex-col items-center justify-center gap-1 rounded-lg border px-3 py-3 text-center text-(--ui-text-primary) transition-colors',
                !custom && amount === value
                  ? 'border-primary bg-primary/10'
                  : 'border-(--ui-stroke-secondary) bg-(--ui-bg-quaternary) hover:bg-(--chrome-action-hover)'
              )}
              data-slot="buy-credits-option"
              key={value}
              onClick={() => choosePreset(value)}
              type="button"
            >
              <span className="text-base font-semibold">{formatEuro(value)}</span>
              <span className="text-[0.6875rem] text-primary" data-slot="buy-credits-amount">
                {copy.creditsLabel(formatCredits(value))}
              </span>
            </button>
          ))}
        </div>
        {custom ? (
          <Input
            aria-label={copy.customAmount}
            autoFocus
            className="w-full"
            max={MAX_CUSTOM_AMOUNT}
            min={MIN_CUSTOM_AMOUNT}
            onBlur={blurCustom}
            onChange={event => setDraft(event.target.value)}
            placeholder={copy.customPlaceholder(formatNumber(MIN_CUSTOM_AMOUNT), formatNumber(MAX_CUSTOM_AMOUNT))}
            type="number"
            value={draft}
          />
        ) : (
          <Button className="w-full" onClick={startCustom} type="button" variant="outline">
            {copy.custom}
          </Button>
        )}
        <DialogFooter>
          <Button className="w-full" onClick={buy} type="button">
            {copy.portalAction}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

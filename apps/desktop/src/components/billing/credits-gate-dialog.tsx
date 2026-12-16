import { useStore } from '@nanostores/react'
import { useMemo } from 'react'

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
import { useI18n } from '@/i18n'
import { openExternalLink } from '@/lib/external-link'
import {
  $buyCreditsOpen,
  $creditsGate,
  closeBuyCreditsDialog,
  closeCreditsGate,
  openBuyCreditsDialog
} from '@/store/credits-gate'

import { BuyCreditsDialog } from './buy-credits-dialog'

export function CreditsGateHost() {
  const gate = useStore($creditsGate)
  const buyOpen = useStore($buyCreditsOpen)
  const { locale, t } = useI18n()
  const copy = t.settings.billing.buyCredits
  const numberFormat = useMemo(() => new Intl.NumberFormat(locale), [locale])

  const title = gate?.kind === 'lowCredits' ? copy.creditsGateLowTitle : copy.creditsGateOutTitle
  const description =
    gate?.kind === 'lowCredits'
      ? copy.creditsGateLowDescription(
          numberFormat.format(gate.required ?? 0),
          numberFormat.format(Math.max(0, gate.remaining))
        )
      : copy.creditsGateOutDescription

  return (
    <>
      <Dialog onOpenChange={open => !open && closeCreditsGate()} open={gate !== null}>
        <DialogContent>
          <DialogHeader className="items-center">
            <div
              className="mb-1 grid size-16 place-items-center rounded-full border border-primary/20 bg-primary/10 text-primary"
              data-slot="credits-gate-logo"
            >
              <Codicon name="zap" size="2rem" />
            </div>
            <DialogTitle className="w-full text-center text-2xl!">{title}</DialogTitle>
            <DialogDescription className="text-center">{description}</DialogDescription>
          </DialogHeader>

          <DialogFooter>
            <Button className="w-full" onClick={openBuyCreditsDialog} type="button">
              {copy.creditsGateBuyAction}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <BuyCreditsDialog
        onOpenChange={open => (open ? openBuyCreditsDialog() : closeBuyCreditsDialog())}
        onOpenUrl={url => openExternalLink(url)}
        open={buyOpen}
      />
    </>
  )
}

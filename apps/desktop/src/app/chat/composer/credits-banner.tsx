import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { useI18n } from '@/i18n'
import { openBuyCreditsDialog } from '@/store/credits-gate'
import { useTeamCredits } from '@/store/team-credits'

export function ComposerCreditsBanner() {
  const { t } = useI18n()
  const { credits } = useTeamCredits()
  const copy = t.settings.billing.buyCredits

  if (credits === null || credits > 0) {
    return null
  }

  return (
    <div
      className="flex w-fit justify-start min-w-0 items-center gap-2 rounded-lg bg-muted px-3 py-1.5 text-xs mt-1"
      data-slot="composer-credits-banner"
    >
      <Codicon aria-hidden className="text-primary" name="zap" size="0.875rem" />
      <span className="min-w-0 truncate text-(--ui-text-secondary)">{copy.creditsBannerMessage}</span>
      <Button
        className="shrink-0 text-primary hover:text-primary/80"
        onClick={openBuyCreditsDialog}
        size="micro"
        type="button"
        variant="text"
      >
        {copy.creditsGateBuyAction}
      </Button>
    </div>
  )
}

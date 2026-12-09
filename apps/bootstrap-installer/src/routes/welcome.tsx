import { useStore } from '@nanostores/react'
import { Info } from 'lucide-react'
import { Switch, Tooltip } from 'radix-ui'
import { type CSSProperties, useId } from 'react'

import { HackeryButton } from '../components/hackery-button'
import { $installGatewayService, startInstall } from '../store'

// Same words as the desktop's `gatewayAutostart` copy (apps/desktop/src/i18n/en_gateway_autostart.ts);
// the desktop this installs opens in the redesigned shell, where the switch lives under System → Startup.
const AUTOSTART_TITLE = 'Run Unitalk in the background at login'
const AUTOSTART_TOOLTIP =
  'Routines and phone connections work without opening the app. If this is off, open Unitalk after you log in to use them. You can change this anytime in Settings → System → Startup.'

/*
 * Welcome screen.
 *
 * Mirrors the desktop's chat intro (apps/desktop/src/components/chat/intro.tsx):
 *   - Unitalk wordmark rendered in Collapse Bold, uppercase, tracked
 *   - mix-blend-plus-lighter so the type "glows" on the canvas
 *   - fit-text utility so the wordmark sizes itself to the column
 *
 * No install-path footer. The default install location is correct for
 * 99% of users; the rest will use the CLI installer with a -HermesHome
 * flag. Showing %LOCALAPPDATA% to grandma is developer-brain.
 *
 * The one option is a single quiet line under Install with its why in an ⓘ tooltip, so the
 * screen stays wing, sentence, button.
 */
export default function Welcome() {
  const installGatewayService = useStore($installGatewayService)
  const autostartId = useId()

  return (
    <div className="hermes-fade-in flex h-full flex-col items-center justify-center px-12 py-10">
      {/* Hero — same recipe the desktop's chat/intro.tsx uses */}
      <div className="w-full max-w-2xl min-w-0 text-center">
        <p
          className="fit-text mx-auto mb-4 w-full font-['Collapse'] font-bold uppercase leading-[0.9] tracking-[0.08em] text-midground mix-blend-plus-lighter dark:text-foreground/90"
          style={
            {
              '--fit-text-line-height': '0.9',
              '--fit-text-max': '6rem',
              '--fit-text-min': '2.5rem'
            } as CSSProperties
          }
        >
          <span>
            <span>Unitalk</span>
          </span>
          <span aria-hidden="true">Unitalk</span>
        </p>

        <p className="m-0 text-balance text-center text-base leading-normal tracking-tight text-muted-foreground">
          The agent that grows with you. We&rsquo;ll set things up in the
          background &mdash; takes a few minutes.
        </p>
      </div>

      <HackeryButton
        className="mt-8 border-primary bg-primary px-8 py-3 text-primary-foreground shadow-[0_6px_24px_color-mix(in_srgb,var(--theme-primary)_22%,transparent)] hover:border-primary hover:bg-primary/90 [&>span:first-child]:text-primary-foreground/55 [&>span:last-child]:text-primary-foreground/55 [&>span:first-child]:group-hover:text-primary-foreground [&>span:last-child]:group-hover:text-primary-foreground"
        label="Install"
        onClick={() => void startInstall()}
      />

      <div className="mt-6 flex items-center justify-center gap-2.5" data-slot="gateway-autostart">
        <Switch.Root
          aria-describedby={`${autostartId}-tooltip`}
          aria-labelledby={`${autostartId}-title`}
          checked={installGatewayService}
          className="inline-flex h-4 w-7 shrink-0 cursor-pointer items-center rounded-full bg-foreground/15 p-0.5 ring-1 ring-inset ring-foreground/20 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/60 data-[state=checked]:bg-primary/85 data-[state=checked]:ring-transparent"
          id={autostartId}
          onCheckedChange={checked => $installGatewayService.set(checked === true)}
        >
          <Switch.Thumb className="pointer-events-none block size-3 rounded-full bg-background shadow-xs transition-transform data-[state=checked]:translate-x-3 data-[state=checked]:bg-primary-foreground data-[state=unchecked]:translate-x-0" />
        </Switch.Root>
        <label
          className="cursor-pointer select-none text-xs text-muted-foreground"
          htmlFor={autostartId}
          id={`${autostartId}-title`}
        >
          {AUTOSTART_TITLE}
        </label>
        <Tooltip.Provider delayDuration={200}>
          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <button
                aria-label="About running Hermes in the background"
                className="inline-flex size-4 shrink-0 cursor-help items-center justify-center rounded-full text-muted-foreground/70 transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/60"
                type="button"
              >
                <Info size={14} />
              </button>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content
                className="z-50 max-w-72 rounded-md bg-foreground px-2.5 py-1.5 text-[0.6875rem] leading-snug text-background shadow-md"
                collisionPadding={12}
                side="bottom"
                sideOffset={6}
              >
                {AUTOSTART_TOOLTIP}
                <Tooltip.Arrow className="fill-foreground" height={5} width={10} />
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>
        </Tooltip.Provider>
        {/* The tooltip text, always in the accessibility tree, so the switch is described without a hover. */}
        <span className="sr-only" id={`${autostartId}-tooltip`}>
          {AUTOSTART_TOOLTIP}
        </span>
      </div>
    </div>
  )
}

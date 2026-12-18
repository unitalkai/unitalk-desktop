import { useStore } from '@nanostores/react'
import { useEffect, useRef } from 'react'

import { isSupportedLocaleValue, type Locale, normalizeLocale, useI18n, useI18nConfigStatus } from '@/i18n'
import { $clerkSession } from '@/store/clerk-session'
import { $unitalkAgentLanguageApplied, unitalkAgentSessionKey } from '@/store/unitalk-agent'

import { useUnitalkAgentLanguage } from './use-unitalk-agent-name'

/** The app locale the onboarding language maps to, or null when it is absent
 *  or the app cannot render it. Aliases (`fr-FR`) resolve through `normalizeLocale`. */
export function resolveAgentLanguageLocale(agentLanguage: null | string | undefined): Locale | null {
  return agentLanguage && isSupportedLocaleValue(agentLanguage) ? normalizeLocale(agentLanguage) : null
}

/** Reconcile the language chosen during Unitalk onboarding with the app language.
 *
 * Applied once per signed-in identity (org:user): when the agent language first
 * arrives and differs, the app switches to it. The choice is recorded in
 * `$unitalkAgentLanguageApplied`, so a manual language pick afterwards is
 * respected on later launches; only a new agent-language value applies again. */
export function useUnitalkAgentLanguageSync(): void {
  const { isSavingLocale, locale, setLocale } = useI18n()
  const { configLoadError, isLoadingConfig } = useI18nConfigStatus()
  const session = useStore($clerkSession)
  const agentLanguage = useUnitalkAgentLanguage()
  const applied = useStore($unitalkAgentLanguageApplied)
  const attemptedRef = useRef(new Set<string>())

  const key = unitalkAgentSessionKey(session)
  const target = resolveAgentLanguageLocale(agentLanguage)

  useEffect(() => {
    if (!key || !target) {
      return
    }

    if (applied[key] === target) {
      return
    }

    // Wait until the initial `display.language` read has settled: switching
    // mid-load would race the provider (and a failed read makes the save fail).
    if (configLoadError || isLoadingConfig || isSavingLocale) {
      return
    }

    // Already there: record the acknowledgment so a later manual pick sticks.
    if (target === locale) {
      $unitalkAgentLanguageApplied.set({ ...$unitalkAgentLanguageApplied.get(), [key]: target })

      return
    }

    const attempt = `${key}\u0000${target}`

    if (attemptedRef.current.has(attempt)) {
      return
    }

    attemptedRef.current.add(attempt)

    void setLocale(target)
      .then(() => {
        $unitalkAgentLanguageApplied.set({ ...$unitalkAgentLanguageApplied.get(), [key]: target })
      })
      .catch(() => undefined)
  }, [applied, configLoadError, isLoadingConfig, isSavingLocale, key, locale, setLocale, target])
}

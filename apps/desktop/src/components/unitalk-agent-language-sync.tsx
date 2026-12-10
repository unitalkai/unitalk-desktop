import { useUnitalkAgentLanguageSync } from '@/hooks/use-unitalk-agent-language-sync'

/** Side-effect-only slot: applies the onboarding `agentLanguage` to the app
 *  language once per identity. Mounted inside `AuthGate` so it only runs for a
 *  signed-in Unitalk account, while still under the i18n provider. */
export function UnitalkAgentLanguageSync(): null {
  useUnitalkAgentLanguageSync()

  return null
}

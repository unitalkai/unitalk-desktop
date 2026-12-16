import { atom } from 'nanostores'

export type CreditsGateKind = 'lowCredits' | 'outOfCredits'

export interface CreditsGate {
  kind: CreditsGateKind
  remaining: number
  required?: number
}

export const $creditsGate = atom<CreditsGate | null>(null)
export const $buyCreditsOpen = atom(false)

export function openCreditsGate(gate: CreditsGate): void {
  $buyCreditsOpen.set(false)
  $creditsGate.set(gate)
}

export function closeCreditsGate(): void {
  $creditsGate.set(null)
}

export function openBuyCreditsDialog(): void {
  $creditsGate.set(null)
  $buyCreditsOpen.set(true)
}

export function closeBuyCreditsDialog(): void {
  $buyCreditsOpen.set(false)
}

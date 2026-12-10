import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type * as I18nModule from '@/i18n'
import { $clerkSession, DISABLED_CLERK_SNAPSHOT } from '@/store/clerk-session'
import { $unitalkAgentLanguageApplied, resetUnitalkAgent } from '@/store/unitalk-agent'

import { resolveAgentLanguageLocale, useUnitalkAgentLanguageSync } from './use-unitalk-agent-language-sync'

const mocks = vi.hoisted(() => {
  const setLocale = vi.fn(async () => undefined)

  return {
    setLocale,
    state: {
      configLoadError: null as Error | null,
      isLoadingConfig: false,
      isSavingLocale: false,
      locale: 'en' as string,
      setLocale
    }
  }
})

const agent = vi.hoisted(() => ({ language: null as null | string }))

vi.mock('@/i18n', async importOriginal => ({
  ...(await importOriginal<typeof I18nModule>()),
  useI18n: () => mocks.state
}))

vi.mock('./use-unitalk-agent-name', () => ({ useUnitalkAgentLanguage: () => agent.language }))

function signIn(): void {
  $clerkSession.set({
    ...DISABLED_CLERK_SNAPSHOT,
    activeOrganization: {
      id: 'org_1',
      imageUrl: null,
      membersCount: 1,
      name: 'Acme',
      role: 'admin',
      slug: 'acme'
    },
    enabled: true,
    organizations: [],
    status: 'signed-in',
    user: {
      email: 'ada@example.test',
      emailVerified: true,
      fullName: 'Ada Lovelace',
      id: 'user_1',
      imageUrl: null,
      username: 'ada'
    }
  })
}

beforeEach(() => {
  mocks.setLocale.mockReset().mockResolvedValue(undefined)
  mocks.state.configLoadError = null
  mocks.state.isLoadingConfig = false
  mocks.state.isSavingLocale = false
  mocks.state.locale = 'en'
  agent.language = null
  $unitalkAgentLanguageApplied.set({})
  resetUnitalkAgent()
  signIn()
})

afterEach(() => {
  cleanup()
  $clerkSession.set({ ...DISABLED_CLERK_SNAPSHOT })
  $unitalkAgentLanguageApplied.set({})
})

describe('resolveAgentLanguageLocale', () => {
  it('maps supported codes and aliases, and ignores absent or unsupported values', () => {
    expect(resolveAgentLanguageLocale('fr')).toBe('fr')
    expect(resolveAgentLanguageLocale('fr-FR')).toBe('fr')
    expect(resolveAgentLanguageLocale('zh-TW')).toBe('zh-hant')
    expect(resolveAgentLanguageLocale(null)).toBeNull()
    expect(resolveAgentLanguageLocale('')).toBeNull()
    expect(resolveAgentLanguageLocale('xx-zz')).toBeNull()
  })
})

describe('useUnitalkAgentLanguageSync', () => {
  it('switches the app language when the agent language differs', async () => {
    agent.language = 'fr'

    renderHook(() => useUnitalkAgentLanguageSync())

    await waitFor(() => expect(mocks.setLocale).toHaveBeenCalledWith('fr'))
    await waitFor(() => expect($unitalkAgentLanguageApplied.get()).toEqual({ 'org_1:user_1': 'fr' }))
  })

  it('does nothing but records the match when the languages are the same', async () => {
    agent.language = 'en'

    renderHook(() => useUnitalkAgentLanguageSync())

    await waitFor(() => expect($unitalkAgentLanguageApplied.get()).toEqual({ 'org_1:user_1': 'en' }))
    expect(mocks.setLocale).not.toHaveBeenCalled()
  })

  it('does nothing when the agent language is absent or unsupported', async () => {
    agent.language = null
    const view = renderHook(() => useUnitalkAgentLanguageSync())
    expect(mocks.setLocale).not.toHaveBeenCalled()

    agent.language = 'xx-zz'
    view.rerender()
    expect(mocks.setLocale).not.toHaveBeenCalled()
    expect($unitalkAgentLanguageApplied.get()).toEqual({})
  })

  it('waits for the initial language read to settle', async () => {
    agent.language = 'fr'
    mocks.state.isLoadingConfig = true
    const view = renderHook(() => useUnitalkAgentLanguageSync())
    expect(mocks.setLocale).not.toHaveBeenCalled()

    mocks.state.isLoadingConfig = false
    view.rerender()

    await waitFor(() => expect(mocks.setLocale).toHaveBeenCalledWith('fr'))
  })

  it('does not re-apply after the user changes the language manually', async () => {
    agent.language = 'fr'

    const view = renderHook(() => useUnitalkAgentLanguageSync())
    await waitFor(() => expect(mocks.setLocale).toHaveBeenCalledTimes(1))

    mocks.state.locale = 'de'
    view.rerender()

    await new Promise(resolve => setTimeout(resolve, 0))
    expect(mocks.setLocale).toHaveBeenCalledTimes(1)
  })

  it('applies a new agent language when the value changes', async () => {
    agent.language = 'fr'
    mocks.state.locale = 'fr'
    const view = renderHook(() => useUnitalkAgentLanguageSync())
    await waitFor(() => expect($unitalkAgentLanguageApplied.get()).toEqual({ 'org_1:user_1': 'fr' }))

    agent.language = 'de'
    view.rerender()

    await waitFor(() => expect(mocks.setLocale).toHaveBeenCalledWith('de'))
  })
})

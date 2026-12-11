import { describe, expect, it } from 'vitest'

import { organizationSettingsCopy } from './organization-settings-copy'

describe('organizationSettingsCopy', () => {
  it('provides French and English copy for the static preview', () => {
    const en = organizationSettingsCopy('en')
    const fr = organizationSettingsCopy('fr')
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort())
    expect(en.preview).toMatch(/example data/i)
    expect(fr.preview).toMatch(/données d’exemple/i)
  })

  it('falls back to English for other locales', () => {
    expect(organizationSettingsCopy('de')).toEqual(organizationSettingsCopy('en'))
  })
})

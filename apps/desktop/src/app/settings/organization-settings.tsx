import { Label } from '@nous-research/ui/ui/components/label'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { OrganizationMark } from '@/components/ui/organization-mark'

import { useOrganizationSettingsCopy } from './organization-settings-copy'
import { SettingsContent } from './primitives'
import { SettingsCard, SettingsGroup, SettingsOverview } from './settings-card'

/** Visual-only preview: values are illustrative and actions do not access Clerk. */
export function OrganizationSettings() {
  const copy = useOrganizationSettingsCopy()
  const row = 'flex flex-wrap items-center gap-3 p-4'

  return (
    <SettingsContent>
      <SettingsOverview>
        <div>
          <p className="mb-3 text-sm text-muted-foreground">{copy.description}</p>
          <p className="text-sm text-muted-foreground" role="note">
            {copy.preview}
          </p>
        </div>
        <SettingsGroup description={copy.profileDescription} title={copy.profile}>
          <SettingsCard classicClassName="mb-6">
            <div className={row}>
              <OrganizationMark className="size-10" name="Unitalk" />
              <span className="min-w-0 flex-1 font-medium">Unitalk</span>
              <Button disabled type="button" variant="outline">
                {copy.updateProfile}
              </Button>
            </div>
          </SettingsCard>
        </SettingsGroup>
        <SettingsGroup description={copy.domainsDescription} title={copy.domains}>
          <SettingsCard classicClassName="mb-6">
            <div className={row}>
              <Label className="font-sans text-sm font-medium normal-case tracking-normal">unitalk.ai</Label>
              <Badge variant="success">{copy.automatic}</Badge>
              <span className="flex-1" />
              <Button disabled type="button" variant="outline">
                {copy.manageDomain}
              </Button>
            </div>
            <div className={row}>
              <Button disabled type="button" variant="ghost">
                {copy.addDomain}
              </Button>
            </div>
          </SettingsCard>
        </SettingsGroup>
        <SettingsGroup title={copy.actions}>
          <SettingsCard classicClassName="mb-6">
            <div className={row}>
              <span className="flex-1">{copy.leave}</span>
              <Button disabled type="button" variant="destructiveOutline">
                {copy.leave}
              </Button>
            </div>
            <div className={row}>
              <span className="flex-1">{copy.delete}</span>
              <Button disabled type="button" variant="destructiveOutline">
                {copy.delete}
              </Button>
            </div>
          </SettingsCard>
        </SettingsGroup>
      </SettingsOverview>
    </SettingsContent>
  )
}

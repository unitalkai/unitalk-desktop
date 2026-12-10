import { useStore } from '@nanostores/react'

import { BrandMark } from '@/components/brand-mark'
import { Badge } from '@/components/ui/badge'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useUnitalkAgentAvatar, useUnitalkAgentName } from '@/hooks/use-unitalk-agent-name'
import { useI18n } from '@/i18n'
import { AlertCircle, Check, Globe, Mail, ShieldCheck, User } from '@/lib/icons'
import { $clerkSession } from '@/store/clerk-session'
import { profileLabel } from '@/store/profile'
import { usePortalShell } from '@/store/shell-variant'

import { ListRow, SettingsContent } from './primitives'
import { useDefaultProfile, useProfileAvatar } from './profile-identity'
import { SettingsCard, SettingsGroup, SettingsOverview } from './settings-card'

export function ProfileSettings() {
  const { t } = useI18n()
  const copy = t.settings.identity
  const redesign = usePortalShell()
  const clerk = useStore($clerkSession)
  const profile = useDefaultProfile()
  const profileName = profile?.name ?? 'default'
  const currentName = profile ? profileLabel(profile) : 'default'
  const agentName = useUnitalkAgentName()
  const agentAvatar = useUnitalkAgentAvatar()
  const displayedName = agentName ?? currentName
  const profileAvatar = useProfileAvatar(profileName)
  const avatar = agentAvatar ?? profileAvatar

  const user = clerk.user
  const userFullName = user?.fullName ?? user?.username ?? '—'
  const userEmail = user?.email ?? '—'
  const userOrganization = clerk.activeOrganization?.name ?? '—'
  const emailVerified = user?.emailVerified === true

  const emailStatus = emailVerified ? (
    <span className="flex items-center gap-1 text-[0.6875rem] font-medium text-emerald-600 dark:text-emerald-300">
      <Check className="size-3" /> {copy.verified}
    </span>
  ) : (
    <span className="flex items-center gap-1 text-[0.6875rem] font-medium text-amber-600 dark:text-amber-300">
      <AlertCircle className="size-3" /> {copy.unverified}
    </span>
  )

  const ownershipBadge = emailVerified ? (
    <Badge className="gap-1.5" variant="success">
      <ShieldCheck />
      {copy.verifiedOwner}
    </Badge>
  ) : (
    <Badge className="gap-1.5" variant="warn">
      <AlertCircle />
      {copy.unverifiedEmail}
    </Badge>
  )

  if (redesign) {
    return (
      <SettingsContent>
        <SettingsOverview>
          <SettingsCard>
            <div data-slot="settings-row">
              <div className="grid">
                <div className="flex items-center gap-3.5">
                  <span
                    aria-label={copy.avatarAlt}
                    className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-(--ui-stroke-tertiary) bg-(--ui-bg-quaternary)"
                    role="img"
                  >
                    {avatar ? (
                      <img alt="" className="size-full object-cover" src={avatar} />
                    ) : (
                      <BrandMark className="size-14" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <Field htmlFor="settings-profile-name" label={copy.nameLabel}>
                      <Input
                        id="settings-profile-name"
                        readOnly
                        size="lg"
                        type="text"
                        value={displayedName}
                      />
                    </Field>
                  </div>
                </div>
              </div>
            </div>
          </SettingsCard>

          <SettingsGroup
            description={copy.ownershipDesc}
            meta={ownershipBadge}
            title={copy.ownershipTitle}
          >
            <SettingsCard>
              <ListRow
                action={<Input disabled type="text" value={userFullName} />}
                title={
                  <span className="flex items-center gap-1.5">
                    <User className="size-3.5" /> {copy.creatorName}
                  </span>
                }
              />

              <ListRow
                action={<Input disabled suffix={emailStatus} type="email" value={userEmail} />}
                title={
                  <span className="flex items-center gap-1.5">
                    <Mail className="size-3.5" /> {copy.creatorEmail}
                  </span>
                }
              />

              <ListRow
                action={<Input disabled type="text" value={userOrganization} />}
                title={
                  <span className="flex items-center gap-1.5">
                    <Globe className="size-3.5" /> {copy.owner}
                  </span>
                }
              />
            </SettingsCard>
          </SettingsGroup>
        </SettingsOverview>
      </SettingsContent>
    )
  }

  return (
    <SettingsContent>
      <div className="mx-auto grid w-full max-w-4xl gap-8">
        <section>
          <div className="flex items-center gap-6">
            <span
              aria-label={copy.avatarAlt}
              className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-(--ui-stroke-tertiary) bg-(--ui-bg-quaternary)"
              role="img"
            >
              {avatar ? (
                <img alt="" className="size-full object-cover" src={avatar} />
              ) : (
                <BrandMark className="size-20" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <Field htmlFor="settings-profile-name" label={copy.nameLabel}>
                <Input
                  className="md:max-w-60"
                  id="settings-profile-name"
                  readOnly
                  size="lg"
                  type="text"
                  value={displayedName}
                />
              </Field>
            </div>
          </div>
        </section>

        <section className="border-t border-(--ui-stroke-tertiary) pt-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="flex items-center gap-2 text-[length:var(--conversation-text-font-size)] font-medium text-foreground">
                {copy.ownershipTitle}
              </h3>
              <p className="mt-0.5 text-[length:var(--conversation-caption-font-size)] leading-(--conversation-caption-line-height) text-(--ui-text-tertiary)">
                {copy.ownershipDesc}
              </p>
            </div>
            {ownershipBadge}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 border-t border-(--ui-stroke-tertiary) pt-4 md:grid-cols-2">
            <Field
              label={
                <span className="flex items-center gap-1.5">
                  <User className="size-3.5" /> {copy.creatorName}
                </span>
              }
            >
              <Input disabled type="text" value={userFullName} />
            </Field>

            <Field
              label={
                <span className="flex items-center gap-1.5">
                  <Mail className="size-3.5" /> {copy.creatorEmail}
                </span>
              }
            >
              <Input disabled suffix={emailStatus} type="email" value={userEmail} />
            </Field>

            <div className="md:col-span-2">
              <Field
                label={
                  <span className="flex items-center gap-1.5">
                    <Globe className="size-3.5" /> {copy.owner}
                  </span>
                }
              >
                <Input disabled type="text" value={userOrganization} />
              </Field>
            </div>
          </div>
        </section>
      </div>
    </SettingsContent>
  )
}

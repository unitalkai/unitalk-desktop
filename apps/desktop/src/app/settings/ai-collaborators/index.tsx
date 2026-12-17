import { useStore } from '@nanostores/react'
import { useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Loader } from '@/components/ui/loader'
import { OrganizationMark } from '@/components/ui/organization-mark'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tip } from '@/components/ui/tooltip'
import { ChevronLeft, ChevronRight, Pencil } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { $clerkSession } from '@/store/clerk-session'
import { notifyError } from '@/store/notifications'

import { CONTROL_TEXT } from '../constants'
import { SettingsContent } from '../primitives'
import { SettingsCard } from '../settings-card'
import { SettingsPageSearchField } from '../settings-page-search'

import { type AiCollaboratorsCopy, useAiCollaboratorsCopy } from './ai-collaborators-copy'
import {
  type AiCollaboratorOwner,
  type AiCollaboratorOwnerOption,
  type AiCollaboratorRow,
  filterAiCollaborators,
  paginateAiCollaborators
} from './ai-collaborators-data'
import { useAiCollaborators } from './use-ai-collaborators'

function normalizeCollaboratorName(value: string): string {
  return value.trim().replace(/\s+/g, ' ')
}

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)

    if (code <= 0x1f || code === 0x7f) {
      return true
    }
  }

  return false
}

function isValidCollaboratorName(value: string): boolean {
  const normalized = normalizeCollaboratorName(value)

  return normalized.length > 0 && normalized.length <= 80 && !hasControlCharacter(normalized)
}

function OwnerSummary({
  className,
  copy,
  owner
}: {
  className?: string
  copy: AiCollaboratorsCopy
  owner: AiCollaboratorOwner
}) {
  if (owner.isCurrentUser) {
    return (
      <span className={cn('flex min-w-0 items-center gap-2', className)}>
        <OrganizationMark className="size-5" imageUrl={owner.imageUrl} name={copy.you} />
        <span className="truncate text-sm font-medium text-(--ui-text-secondary)">{copy.you}</span>
      </span>
    )
  }

  if (owner.userId) {
    const label = owner.name || owner.email || copy.ownerFallback

    return (
      <span className={cn('flex min-w-0 items-center gap-2', className)} title={owner.email ?? label}>
        <OrganizationMark className="size-5" imageUrl={owner.imageUrl} name={label} />
        <span className="truncate text-sm font-medium text-(--ui-text-secondary)">{label}</span>
      </span>
    )
  }

  return (
    <span className={cn('block truncate text-sm italic text-(--ui-text-tertiary)', className)}>{copy.noUser}</span>
  )
}

function OwnerSelect({
  copy,
  disabled,
  label,
  onChange,
  owner,
  ownerOptions,
  value
}: {
  copy: AiCollaboratorsCopy
  disabled: boolean
  label: string
  onChange: (ownerId: string) => void
  owner: AiCollaboratorOwner
  ownerOptions: AiCollaboratorOwnerOption[]
  value: string
}) {
  const selectedOption = value ? ownerOptions.find(option => option.userId === value) : undefined
  const isCurrentOwner = Boolean(value && owner.isCurrentUser && value === owner.userId)
  const selectedLabel = isCurrentOwner
    ? copy.you
    : (selectedOption?.label ??
      (value && value === owner.userId ? owner.name || owner.email || copy.ownerFallback : null))
  const selectedImage = isCurrentOwner
    ? owner.imageUrl
    : (selectedOption?.imageUrl ?? (value && value === owner.userId ? owner.imageUrl : null))

  return (
    <Select
      disabled={disabled}
      onValueChange={next => {
        if (next && next !== value) {
          onChange(next)
        }
      }}
      value={value}
    >
      <SelectTrigger
        aria-label={label}
        className={cn('w-56 [&_[data-slot=select-value]]:truncate', CONTROL_TEXT)}
      >
        <SelectValue className="min-w-0 truncate" placeholder={copy.assignOwner}>
          {selectedLabel ? (
            <span className="flex min-w-0 items-center gap-2">
              <OrganizationMark className="size-5" imageUrl={selectedImage} name={selectedLabel} />
              <span className="truncate">{selectedLabel}</span>
            </span>
          ) : null}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {ownerOptions.map(option => (
          <SelectItem
            key={option.userId}
            textValue={[option.label, option.email].filter(Boolean).join(' ')}
            value={option.userId}
          >
            <span className="flex min-w-0 items-center gap-2">
              <OrganizationMark className="size-5" imageUrl={option.imageUrl} name={option.label} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{option.label}</span>
                {option.email && option.email !== option.label ? (
                  <span className="truncate text-[length:var(--conversation-caption-font-size)] text-(--ui-text-tertiary)">
                    {option.email}
                  </span>
                ) : null}
              </span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function SignedInAiCollaborators({ copy }: { copy: AiCollaboratorsCopy }) {
  const state = useAiCollaborators(copy.agentFallback)
  const [searchTerm, setSearchTerm] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const [editingKey, setEditingKey] = useState<null | string>(null)
  const [draftName, setDraftName] = useState('')
  const [draftOwnerId, setDraftOwnerId] = useState('')
  const [savingKey, setSavingKey] = useState<null | string>(null)

  const filtered = useMemo(() => filterAiCollaborators(state.rows, searchTerm), [searchTerm, state.rows])
  const paged = paginateAiCollaborators(filtered, currentPage)

  const cancelEdit = () => {
    setEditingKey(null)
    setDraftName('')
    setDraftOwnerId('')
  }

  const handleSearchChange = (value: string) => {
    setSearchTerm(value)
    setCurrentPage(1)
    cancelEdit()
  }

  const changePage = (page: number) => {
    setCurrentPage(page)
    cancelEdit()
  }

  const startEdit = (row: AiCollaboratorRow) => {
    if (editingKey !== null) {
      return
    }

    setEditingKey(row.key)
    setDraftName(row.name)
    setDraftOwnerId(row.owner.userId ?? '')
  }

  const handleSave = async (row: AiCollaboratorRow) => {
    if (!isValidCollaboratorName(draftName)) {
      return
    }

    const normalized = normalizeCollaboratorName(draftName)
    setSavingKey(row.key)

    try {
      const ownerChanged = draftOwnerId !== '' && draftOwnerId !== (row.owner.userId ?? '')

      if (ownerChanged) {
        await state.assignOwner(row, draftOwnerId)
      }

      if (normalized !== row.name) {
        state.setLocalName(row, normalized)
      }

      cancelEdit()
    } catch (error) {
      notifyError(error, copy.assignFailed)
    } finally {
      setSavingKey(null)
    }
  }

  if (state.isLoading) {
    return (
      <SettingsContent>
        <SettingsCard classicClassName="mt-3 rounded-lg border border-(--ui-stroke-secondary)">
          <div className="flex justify-center py-6">
            <Loader className="size-6 text-(--ui-text-tertiary)" label={copy.loading} type="rose-curve" />
          </div>
        </SettingsCard>
      </SettingsContent>
    )
  }

  if (state.error) {
    return (
      <SettingsContent>
        <SettingsCard classicClassName="mt-3 rounded-lg border border-(--ui-stroke-secondary)">
          <EmptyState
            action={
              <Button
                onClick={() => void state.retry().catch(() => undefined)}
                size="sm"
                type="button"
                variant="outline"
              >
                {copy.retry}
              </Button>
            }
            title={copy.loadFailed}
          />
        </SettingsCard>
      </SettingsContent>
    )
  }

  const nameError = editingKey !== null && !isValidCollaboratorName(draftName) ? copy.nameInvalid : null

  return (
    <SettingsContent>
      <SettingsPageSearchField
        onChange={handleSearchChange}
        placeholder={copy.searchPlaceholder}
        value={searchTerm}
      />

      <SettingsCard
        classicClassName="mt-3 overflow-hidden rounded-lg border border-(--ui-stroke-secondary) px-3"
      >
        {state.rows.length === 0 ? (
          <EmptyState description={copy.emptyDesc} title={copy.emptyTitle} />
        ) : filtered.length === 0 ? (
          <EmptyState title={copy.noResults(searchTerm)} />
        ) : (
          <table className="w-full table-fixed border-collapse text-left">
            <colgroup>
              <col />
              <col className="w-56" />
              <col className="w-40" />
            </colgroup>
            <thead>
              <tr className="border-b border-(--ui-stroke-tertiary) text-[length:var(--conversation-caption-font-size)] text-(--ui-text-tertiary)">
                <th className="py-2 pr-3 font-medium" scope="col">
                  {copy.agentColumn}
                </th>
                <th className="py-2 font-medium" scope="col">
                  {copy.assignedColumn}
                </th>
                <th className="py-2 pl-3 text-right font-medium" scope="col">
                  {copy.actionsColumn}
                </th>
              </tr>
            </thead>
            <tbody>
              {paged.rows.map((row, index) => {
                const editing = editingKey === row.key
                const saving = savingKey === row.key

                return (
                  <tr
                    className={cn(index < paged.rows.length - 1 && 'border-b border-(--ui-stroke-tertiary)')}
                    key={row.key}
                  >
                    <td className="py-3 pr-3 align-middle">
                      <div className="flex min-w-0 items-center gap-3">
                        <OrganizationMark className="size-8" imageUrl={row.imageUrl} name={row.name} />
                        <div className="min-w-0 flex-1">
                          {editing ? (
                            <>
                              <Input
                                aria-invalid={Boolean(nameError) || undefined}
                                aria-label={copy.nameLabel}
                                maxLength={80}
                                onChange={event => setDraftName(event.target.value)}
                                placeholder={copy.namePlaceholder}
                                value={draftName}
                              />
                              {nameError ? (
                                <p className="mt-1 text-[length:var(--conversation-caption-font-size)] text-destructive">
                                  {nameError}
                                </p>
                              ) : null}
                            </>
                          ) : (
                            <>
                              <span className="block truncate text-foreground" title={row.name}>
                                {row.name}
                              </span>
                              <span
                                className="mt-0.5 block truncate text-[length:var(--conversation-caption-font-size)] text-(--ui-text-tertiary)"
                                title={row.agentEmail}
                              >
                                {row.agentEmail}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3 align-middle">
                      {editing ? (
                        <OwnerSelect
                          copy={copy}
                          disabled={saving || !row.instanceId}
                          label={copy.ownerLabel(row.name)}
                          onChange={setDraftOwnerId}
                          owner={row.owner}
                          ownerOptions={state.ownerOptions}
                          value={draftOwnerId}
                        />
                      ) : (
                        <OwnerSummary className="w-56" copy={copy} owner={row.owner} />
                      )}
                    </td>
                    <td className="py-3 pl-3 text-right align-middle">
                      {state.isAdmin && row.instanceId ? (
                        editing ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              disabled={Boolean(nameError) || saving}
                              loading={saving}
                              onClick={() => void handleSave(row)}
                              size="sm"
                              type="button"
                              variant="default"
                            >
                              {copy.save}
                            </Button>
                            <Button disabled={saving} onClick={cancelEdit} size="sm" type="button" variant="ghost">
                              {copy.cancel}
                            </Button>
                          </div>
                        ) : (
                          <Tip label={copy.configure}>
                            <Button
                              aria-label={`${copy.configure} ${row.name}`}
                              disabled={editingKey !== null || savingKey !== null}
                              onClick={() => startEdit(row)}
                              size="icon-sm"
                              type="button"
                              variant="ghost"
                            >
                              <Pencil />
                            </Button>
                          </Tip>
                        )
                      ) : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </SettingsCard>

      {filtered.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-[length:var(--conversation-caption-font-size)] text-(--ui-text-tertiary)">
          <span>{copy.displaying(paged.startIndex + 1, paged.endIndex, filtered.length)}</span>
          <div className="flex items-center gap-1.5">
            <Button
              aria-label={copy.previousPage}
              disabled={paged.page <= 1}
              onClick={() => changePage(paged.page - 1)}
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <span className="min-w-24 text-center font-medium text-(--ui-text-secondary)">
              {copy.pageOf(paged.page, paged.totalPages)}
            </span>
            <Button
              aria-label={copy.nextPage}
              disabled={paged.page >= paged.totalPages}
              onClick={() => changePage(paged.page + 1)}
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      )}
    </SettingsContent>
  )
}

export function AiCollaboratorsSettings() {
  const copy = useAiCollaboratorsCopy()
  const clerk = useStore($clerkSession)

  if (clerk.status === 'loading') {
    return (
      <SettingsContent>
        <SettingsCard classicClassName="mt-3 rounded-lg border border-(--ui-stroke-secondary)">
          <div className="flex justify-center py-6">
            <Loader className="size-6 text-(--ui-text-tertiary)" label={copy.loading} type="rose-curve" />
          </div>
        </SettingsCard>
      </SettingsContent>
    )
  }

  if (clerk.status !== 'signed-in' || !clerk.activeOrganization) {
    return (
      <SettingsContent>
        <SettingsCard classicClassName="mt-3 rounded-lg border border-(--ui-stroke-secondary)">
          <EmptyState title={copy.selectOrg} />
        </SettingsCard>
      </SettingsContent>
    )
  }

  if (clerk.orgRole !== 'org:admin') {
    return (
      <SettingsContent>
        <SettingsCard classicClassName="mt-3 rounded-lg border border-(--ui-stroke-secondary)">
          <EmptyState description={copy.adminOnlyDescription} title={copy.adminOnlyTitle} />
        </SettingsCard>
      </SettingsContent>
    )
  }

  return <SignedInAiCollaborators copy={copy} />
}

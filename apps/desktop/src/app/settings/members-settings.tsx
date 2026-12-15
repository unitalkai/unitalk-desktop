import { Label } from '@nous-research/ui/ui/components/label'
import { useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { OrganizationMark } from '@/components/ui/organization-mark'
import { MoreHorizontal, Search } from '@/lib/icons'

import { SettingsContent } from './primitives'
import { SettingsCard, SettingsOverview } from './settings-card'

interface ExampleMember {
  id: string
  name: string
  email?: string
  role: 'Admin' | 'Member' | 'AI Collaborator'
  assignedTo?: string
  needsConfiguration?: boolean
}

const EXAMPLE_MEMBERS: readonly ExampleMember[] = [
  { id: 'example-1', name: 'Sophie Martin', email: 'sophie@example.test', role: 'Admin' },
  { id: 'example-2', name: 'Alex Dupont', email: 'alex@example.test', role: 'Member' },
  { id: 'example-3', name: 'Milo', email: 'milo@example.test', role: 'AI Collaborator', assignedTo: 'Sophie Martin' },
  { id: 'example-4', name: 'AI Collaborator', role: 'AI Collaborator', needsConfiguration: true }
]

function MemberRow({ member }: { member: ExampleMember }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [assignee, setAssignee] = useState('')
  const cell = 'px-3 py-4 align-middle'
  return (
    <tr
      aria-label={member.needsConfiguration ? 'AI Collaborator, not configured' : undefined}
      className="border-t border-(--ui-stroke-secondary)"
    >
      <td className={cell}>
        <div className="flex items-center gap-2.5">
          <OrganizationMark name={member.name} />
          {editing ? (
            <Input
              aria-label="AI collaborator name"
              onChange={event => setName(event.target.value)}
              placeholder="Enter a name…"
              value={name}
            />
          ) : (
            <div className="min-w-0">
              <div className="font-medium">{member.name}</div>
              {member.email && <div className="text-xs text-muted-foreground">{member.email}</div>}
              {member.needsConfiguration && <Badge variant="muted">Not configured</Badge>}
            </div>
          )}
        </div>
      </td>
      <td className={cell}>
        {editing ? (
          <select
            aria-label="Select a member"
            className="w-full rounded border border-(--ui-stroke-secondary) bg-background px-2 py-2 text-xs"
            onChange={event => setAssignee(event.target.value)}
            value={assignee}
          >
            <option value="">Select a member…</option>
            <option value="example-1">Sophie Martin</option>
            <option value="example-2">Alex Dupont</option>
          </select>
        ) : (
          (member.assignedTo ?? '—')
        )}
      </td>
      <td className={cell}>{member.role}</td>
      <td className={`${cell} text-right`}>
        {editing ? (
          <div className="flex justify-end gap-1">
            <Button disabled size="sm" type="button">
              Assign
            </Button>
            <Button onClick={() => setEditing(false)} size="sm" type="button" variant="ghost">
              Cancel
            </Button>
          </div>
        ) : member.needsConfiguration ? (
          <Button onClick={() => setEditing(true)} size="sm" type="button" variant="outline">
            Configure
          </Button>
        ) : (
          <Button aria-label={`Actions for ${member.name}`} disabled size="icon-sm" type="button" variant="ghost">
            <MoreHorizontal />
          </Button>
        )}
      </td>
    </tr>
  )
}

/** Design-only preview. All members are examples and no organization data is changed. */
export function MembersSettings() {
  const [search, setSearch] = useState('')
  const matches = EXAMPLE_MEMBERS.filter(member =>
    [member.name, member.email, member.role, member.assignedTo].some(value =>
      value?.toLowerCase().includes(search.trim().toLowerCase())
    )
  )
  return (
    <SettingsContent>
      <SettingsOverview>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm text-muted-foreground">Manage your organization’s members and AI collaborators.</p>
            <p className="mt-2 text-xs text-muted-foreground" role="note">
              Design preview: example data only. Organization management is not connected yet.
            </p>
          </div>
          <Button disabled type="button">
            Invite
          </Button>
        </div>
        <div aria-label="Member management" className="portal-settings-tabs" role="tablist">
          <button aria-selected="true" className="portal-settings-tab" role="tab" type="button">
            Members <Badge variant="muted">4</Badge>
          </button>
          <button aria-selected="false" className="portal-settings-tab" disabled role="tab" type="button">
            Invitations
          </button>
          <button aria-selected="false" className="portal-settings-tab" disabled role="tab" type="button">
            Requests
          </button>
        </div>
        <div aria-label="Members" role="tabpanel">
          <div className="mb-4 max-w-xs">
            <Input
              aria-label="Search members"
              onChange={event => setSearch(event.target.value)}
              placeholder="Search members…"
              prefix={<Search className="size-4" />}
              value={search}
            />
          </div>
          <SettingsCard classicClassName="">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
                <thead>
                  <tr className="text-xs text-muted-foreground">
                    <th className="px-3 py-3 font-medium" scope="col">
                      <Label className="font-sans normal-case tracking-normal">User</Label>
                    </th>
                    <th className="px-3 py-3 font-medium" scope="col">
                      Assigned to
                    </th>
                    <th className="px-3 py-3 font-medium" scope="col">
                      Role
                    </th>
                    <th className="px-3 py-3 text-right font-medium" scope="col">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {matches.map(member => (
                    <MemberRow key={member.id} member={member} />
                  ))}
                </tbody>
              </table>
              {!matches.length && <p className="p-4 text-sm text-muted-foreground">No members match your search.</p>}
            </div>
          </SettingsCard>
          <p className="mt-4 text-xs text-muted-foreground">
            A person must accept their invitation before an AI collaborator can be assigned to them.
          </p>
        </div>
      </SettingsOverview>
    </SettingsContent>
  )
}

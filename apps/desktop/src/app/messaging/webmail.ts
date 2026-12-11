import { useEffect, useState } from 'react'

import { pluginRest } from '@/api/plugins'
import type { ProfileScope } from '@/hermes'
import { openExternalLink } from '@/lib/external-link'
import { isBrowserHostedDesktop } from '@/lib/platform'

const PLUGIN = 'unitalk-mailbox'

export interface WebmailStatus {
  available: boolean
  address: null | string
  url: string
}

interface WebmailSession {
  signed_in: boolean
  url: string
}

/** The agent's Unitalk webmail, or null while unknown or when the instance has no such mailbox. */
export function useWebmail(scope: ProfileScope, enabled: boolean): null | WebmailStatus {
  const [status, setStatus] = useState<null | WebmailStatus>(null)
  // Keyed by value: an owner-pinned scope is an object a parent may rebuild on every render.
  const scopeKey = JSON.stringify(scope ?? null)

  useEffect(() => {
    if (!enabled) {
      setStatus(null)

      return
    }

    let live = true

    pluginRest<WebmailStatus>(PLUGIN, '/webmail', { scope })
      .then(result => live && setStatus(result.available ? result : null))
      .catch(() => live && setStatus(null))

    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scope is read through scopeKey
  }, [enabled, scopeKey])

  return status
}

// Opens the tab before the sign-in request so popup blockers allow it.
export async function openWebmail(status: WebmailStatus, scope: ProfileScope): Promise<void> {
  if (!isBrowserHostedDesktop()) {
    openExternalLink(status.url)

    return
  }

  const tab = window.open('about:blank', '_blank')

  if (tab) {
    tab.opener = null
  }

  try {
    const session = await pluginRest<WebmailSession>(PLUGIN, '/webmail/session', { method: 'POST', scope })

    if (tab) {
      tab.location.replace(session.url)
    } else {
      window.open(session.url, '_blank', 'noopener,noreferrer')
    }
  } catch (error) {
    tab?.close()
    throw error
  }
}

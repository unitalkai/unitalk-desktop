import crypto from 'node:crypto'

import type { Session } from 'electron'

import {
  createUnitalkManagedConnection,
  initializeUnitalkSession,
  managedInstanceRequest,
  resolveUnitalkInstance
} from './unitalk-instance'

interface RuntimeDeps {
  activate: (origin: string, assertCurrent: () => void) => Promise<void>
  captureCookies: (session: Session, partition: string, origin: string) => Promise<void>
  clearMirror: (partition: string, origin: string) => void
  currentConfig: () => { mode?: string; remote?: { url?: string } }
  fetch: (url: string, init: RequestInit) => Promise<Response>
  isAuthRejection: (error: unknown) => boolean
  notifyReauth: () => void
  registry: () => { connections: Array<{ id?: string; kind?: string; url?: string }> }
  session: (partition: string) => Session | null
}

/** Own the managed account's isolated jar without changing other remote connections. */
export function createUnitalkInstanceRuntime(deps: RuntimeDeps) {
  let active: { connectionId?: string; origin: string; partition: string } | null = null
  // Keep a signed-out origin bound to its now-empty jar, never a legacy jar.
  const partitions = new Map<string, string>()

  function partition(url: unknown): string | null {
    if (typeof url !== 'string') {return null}
    let origin: string
    try {
      origin = new URL(url).origin
    } catch {
      return null
    }
    const name = partitions.get(origin)
    return name && managedInstanceRequest(url, origin, deps.registry().connections) ? name : null
  }

  async function clear(): Promise<void> {
    const previous = active
    if (!previous) {return}
    deps.clearMirror(previous.partition, previous.origin)
    const session = deps.session(previous.partition)
    if (session) {await session.clearStorageData({ storages: ['cookies'] })}
    active = null
  }

  const connection = createUnitalkManagedConnection({
    clear,
    lookup: (identity, token) => resolveUnitalkInstance(
      (url, init) => deps.fetch(url, { ...init, credentials: 'omit' }), token, identity
    ),
    initialize: async (instance, identity, token) => {
      const key = JSON.stringify([identity.userId, identity.organizationId, identity.sessionId])
      const digest = crypto.createHash('sha256').update(`${key}:${instance.id}`).digest('hex')
      const jar = { origin: instance.origin, partition: `persist:unitalk-instance-${digest}` }
      active = jar
      partitions.set(jar.origin, jar.partition)
      const session = deps.session(jar.partition)
      if (!session) {throw new Error('Unitalk session partition is unavailable')}
      await initializeUnitalkSession((url, init) => session.fetch(url, init), token, identity, instance)
      await deps.captureCookies(session, jar.partition, jar.origin)
    },
    activate: deps.activate
  })

  return {
    ...connection,
    partition,
    loginPartition: (url: unknown, connectionId: string) => {
      const name = partition(url)
      return name && (!connectionId || connectionId === active?.connectionId) ? name : null
    },
    adoptPrimary: (connectionId: string) => {
      if (active) {active.connectionId = connectionId}
    },
    onTicketFailure: (url: string, error: unknown) => {
      if (!active || partition(url) !== active.partition || !deps.isAuthRejection(error)) {return}
      const current = deps.currentConfig()
      if (current?.mode === 'remote' && current.remote?.url === active.origin) {deps.notifyReauth()}
    }
  }
}

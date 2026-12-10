/** Unitalk's account endpoints are the authority for the desktop's managed gateway. */
export interface UnitalkIdentity {
  organizationId: null | string
  sessionId: string
  userId: string
}

export interface UnitalkInstance {
  id: string
  origin: string
}

/** A saved gateway below this origin owns its own path and must keep its own jar. */
export function managedInstanceRequest(
  requestUrl: string,
  origin: string,
  connections: Array<{ kind?: string; url?: string }>
): boolean {
  const request = new URL(requestUrl)
  if (request.origin !== origin) {return false}
  return !connections.some(connection => {
    if ((connection.kind !== 'remote' && connection.kind !== 'cloud') || !connection.url) {return false}
    try {
      const saved = new URL(connection.url)
      const base = saved.pathname.replace(/\/+$/, '')
      return saved.origin === origin && Boolean(base) &&
        (request.pathname === base || request.pathname.startsWith(`${base}/`))
    } catch {
      return false
    }
  })
}

type Fetcher = (url: string, init: RequestInit) => Promise<Response>

export class UnitalkInstanceError extends Error {
  constructor(message: string, readonly status: number, readonly endpoint = '/api/instance') {
    super(message)
    this.name = 'UnitalkInstanceError'
  }
}

async function request(fetcher: Fetcher, url: URL, token: string): Promise<Record<string, unknown>> {
  const response = await fetcher(url.toString(), {
    cache: 'no-store',
    credentials: 'include',
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    redirect: 'error',
    signal: AbortSignal.timeout(30_000)
  })
  const text = await response.text()
  let body: unknown

  try {
    body = JSON.parse(text)
  } catch {
    const message = text && !text.trimStart().startsWith('<') ? text.slice(0, 300) : 'Invalid Unitalk response'
    throw new UnitalkInstanceError(message, response.status, url.pathname)
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new UnitalkInstanceError('Invalid Unitalk response', response.status, url.pathname)
  }

  const record = body as Record<string, unknown>

  if (!response.ok || typeof record.error === 'string') {
    throw new UnitalkInstanceError(
      typeof record.error === 'string' ? record.error : `Unitalk request failed (${response.status})`,
      response.status,
      url.pathname
    )
  }

  return record
}

function instanceOrigin(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new Error('Invalid Unitalk instance domain')
  }

  const url = new URL(`https://${raw}`)

  if (
    url.host !== raw.toLowerCase() || !url.hostname.endsWith('.unitalk.ai') ||
    url.port || url.username || url.password || url.pathname !== '/' || url.search || url.hash
  ) {
    throw new Error('Invalid Unitalk instance domain')
  }

  return url.origin
}

export async function resolveUnitalkInstance(
  fetcher: Fetcher,
  token: string,
  identity: UnitalkIdentity
): Promise<UnitalkInstance> {
  if (!token || !identity.sessionId || !identity.userId || !identity.organizationId) {
    throw new UnitalkInstanceError('Select an organization to open your instance.', 403)
  }

  const { instance } = await request(fetcher, new URL('https://unitalk.ai/api/instance'), token)

  if (!instance || typeof instance !== 'object' || Array.isArray(instance)) {
    throw new UnitalkInstanceError('Instance not found', 404)
  }

  const row = instance as Record<string, unknown>

  if (
    row.app !== 'hermes' || typeof row._id !== 'string' || !row._id ||
    row.userId !== identity.userId || row.ownerId !== identity.organizationId
  ) {
    throw new Error('The instance does not match the selected account or organization.')
  }

  if (row.status !== 'ready') {
    throw new UnitalkInstanceError('Activate your instance in Unitalk to continue.', 409)
  }

  return { id: row._id, origin: instanceOrigin(row.webDomain) }
}

export async function initializeUnitalkSession(
  fetcher: Fetcher,
  token: string,
  identity: UnitalkIdentity,
  instance: UnitalkInstance
): Promise<void> {
  const url = new URL('https://unitalk.ai/api/auth-init')
  url.search = new URLSearchParams({ instanceId: instance.id, session: identity.sessionId }).toString()
  const body = await request(fetcher, url, token)

  if (typeof body.url !== 'string') {
    throw new Error('Unitalk did not return an instance URL')
  }

  const destination = new URL(body.url)

  if (destination.origin !== instance.origin || destination.username || destination.password) {
    throw new Error('Unitalk returned a different instance URL')
  }
}

interface ManagedConnectionDeps {
  lookup: (identity: UnitalkIdentity, token: string) => Promise<UnitalkInstance>
  initialize: (instance: UnitalkInstance, identity: UnitalkIdentity, token: string) => Promise<void>
  activate: (origin: string, assertCurrent: () => void) => Promise<void>
  clear: () => Promise<void>
}

export interface ManagedConnectionResult {
  ok: boolean
  error?: string
  status?: number
}

/** Cookie writes and route changes cannot race an account switch or sign-out. */
export function createUnitalkManagedConnection(deps: ManagedConnectionDeps) {
  let epoch = 0
  let queue = Promise.resolve()
  let flight: { key: string; promise: Promise<ManagedConnectionResult> } | null = null

  function connect(identity: UnitalkIdentity, token: string): Promise<ManagedConnectionResult> {
    const key = JSON.stringify([identity.userId, identity.organizationId, identity.sessionId])
    if (flight?.key === key) {return flight.promise}
    const current = ++epoch
    const assertCurrent = () => {
      if (current !== epoch) {throw new Error('Unitalk session changed')}
    }
    const promise = queue.then(async (): Promise<ManagedConnectionResult> => {
      try {
        assertCurrent()
        await deps.clear()
        assertCurrent()
        const instance = await deps.lookup(identity, token)
        assertCurrent()
        await deps.initialize(instance, identity, token)
        assertCurrent()
        await deps.activate(instance.origin, assertCurrent)
        assertCurrent()
        return { ok: true }
      } catch (error) {
        try {
          await deps.clear()
        } catch {
          return { ok: false, error: 'Could not clear the Unitalk session. Please retry.', status: 0 }
        }
        if (error instanceof UnitalkInstanceError) {
          const status = error.endpoint === '/api/auth-init' && (error.status === 403 || error.status === 404)
            ? 0 : error.status
          return { ok: false, error: error.message, status }
        }
        return { ok: false, error: 'Could not connect to your Unitalk instance. Please retry.', status: 0 }
      }
    })
    queue = promise.then(() => undefined)
    flight = { key, promise }
    void promise.then(() => {
      if (flight?.promise === promise) {flight = null}
    })
    return promise
  }

  async function disconnect(): Promise<void> {
    ++epoch
    flight = null
    const pending = queue.then(deps.clear)
    queue = pending.catch(() => undefined)
    await pending
  }

  return { connect, disconnect }
}

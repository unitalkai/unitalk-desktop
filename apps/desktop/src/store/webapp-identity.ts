export interface WebappIdentity {
  sessionId: string
  userId: string
  organizationId: null | string
}

export function sameWebappIdentity(left: WebappIdentity | null, right: WebappIdentity | null): boolean {
  return left?.sessionId === right?.sessionId &&
    left?.userId === right?.userId &&
    left?.organizationId === right?.organizationId
}

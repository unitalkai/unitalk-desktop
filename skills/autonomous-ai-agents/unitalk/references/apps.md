# Application access and MCP routing

## Find and verify the intended integration

1. Identify the app, requested operation, and intended account. Respect an explicitly requested custom MCP or account; never silently switch accounts, workspaces, or tenants.
2. Discover relevant Pipedream MCP tools first. Search using the app name and concrete operation, or inspect the schema directly when the exact tool name is visible. Identify the source of each result: generic tool search may also return Nous-hosted connectors (`connectors__*`), which are not the Unitalk app path. Do not use them for access, status checks, or authorization.
3. If catalog discovery is inconclusive, inspect configured servers with `hermes mcp list` when that supported command is available, and use `hermes mcp test <server-name>` for the observed server name when needed. A successful probe establishes transport connectivity and tool discovery, not account access. Never expose configuration secrets or bypass session/tool restrictions to reach an unexposed tool.
4. If Pipedream has no suitable accessible capability, check user-added custom MCPs for the intended account. Verify identity or ask when account choice is ambiguous; an outage on one connection does not authorize switching to another account.
5. For a connection question, use a minimally scoped read-only identity or listing call where available. Report the actual evidence. Distinguish a missing tool, unavailable session capability, expired authorization, insufficient permissions, missing resource sharing, and transient failure. A failed resource lookup or empty result does not prove the whole integration is disconnected.

## Perform the requested task

1. Inspect the tool schema and resolve required inputs. For search, inspect returned identifiers and titles, try distinctive fragments when results are noisy, and paginate before treating the result set as exhaustive.
2. For an edit, retrieve the exact target before writing. Preserve supplied identifiers literally and validate their format rather than repairing them by guesswork. Read the requested source material and preserve unrelated target content.
3. Apply required approvals and choose the least destructive supported write. Do not delete existing content before a replacement has been safely written and verified when the integration requires separate operations. Do not switch to a hosted connector merely because it offers a convenient operation.
4. Read back the exact target after the write and compare the requested content or properties. Metadata alone does not verify document body content. If verification is unavailable, report that limitation rather than claiming a verified result. Avoid blind retries of writes with uncertain outcomes.

## Connection and recovery

Follow the actual Unitalk connection flow exposed in the deployment. Do not direct users to the Nous Portal or its hosted authorization flow, invent interface steps, or request secrets in chat. A tool's hosted-connector reconnection hint does not override Unitalk routing.

If the intended MCP is configured but unavailable in this session, explain the distinction and use a supported recovery workflow within current permissions. Ask for reconnection only when evidence from the intended integration supports an authorization problem. Do not initiate a separate OAuth setup merely because standard Hermes credentials are absent.

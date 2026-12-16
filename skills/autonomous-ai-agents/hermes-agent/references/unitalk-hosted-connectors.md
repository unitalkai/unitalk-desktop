# Unitalk: exclude Nous-hosted app connectors

## Scope

Use this reference when configuring or verifying the exclusion of Nous-hosted
app connectors in a Unitalk deployment. Follow the `unitalk` skill for product
routing: Pipedream MCP first, then appropriate user-added custom MCPs.

Three independent mechanisms must remain distinct:
- **Nous hosted connector surface:** remote app tools named `connectors__*`.
- **Native MCP client:** transport and discovery for configured MCP servers,
  including Pipedream and custom MCPs.
- **Unitalk AI Gateway:** Unitalk's model access, not the hosted app connector surface.

The setting below disables the hosted connector routes handled by Hermes's
connector bridge. It is not a network-wide firewall, a revocation of remote
accounts, or a switch for every Nous service. Do not delete MCP servers,
change model providers, revoke accounts, or disable unrelated tools to obtain
this result.

## Apply to an authorized profile

1. Resolve `$HERMES_HOME` and confirm the requested scope. Do not change other
   profiles or the organization's deployment template without authorization.
2. Inspect the current value:

   ```bash
   hermes config get tools.connectors.enabled
   ```

3. When the user authorizes disabling hosted connectors on that profile, use
   the supported configuration command rather than editing YAML:

   ```bash
   hermes config set tools.connectors.enabled false
   hermes config get tools.connectors.enabled
   ```

   Expected saved configuration (illustration only):

   ```yaml
   tools:
     connectors:
       enabled: false
   ```

4. Confirm the installed connector availability gate honors the setting.
   In versions using `tools/connectors/gateway/config.py`, `load_config()`
   reads `tools.connectors` and `connectors_available()` returns false before
   entitlement or identity checks when disabled. Inspect the installed code
   before relying on this implementation detail; do not contact Nous to test
   an app connection or mint an identity.
5. Preserve active-conversation prompt caching: do not rewrite previous
   messages, mutate its tool schemas, or restart the live gateway merely to
   hide stale descriptions. Verify the refreshed catalog in a new session,
   or use a supported reload during an approved maintenance window if needed.
6. Verify an authorized Pipedream read still works. Separately check that a
   fresh session's connector gate is disabled and hosted tools are not routed.
   A successful Pipedream read proves only that integration and target at that
   time, not every configured app or custom MCP.
7. Report saved configuration, gate verification, MCP read verification, and
   fresh-session end-to-end verification separately. Never claim the latter
   solely because the configuration command succeeded.

## Why the instruction box is not enough

Tool search can merge local MCP results with hosted connector results when
the hosted surface is enabled. The built-in tool descriptions may also
mention hosted account connection flows. The Unitalk instruction box guides
the agent, while the configuration gate excludes the unwanted route. Do not
mistake an old description remaining in an existing conversation for proof
that the disabled route is still operational.

Keep the patch and this configuration decision in the approved deployment
process so an upstream skill refresh does not remove the Unitalk guidance.
Do not assume a change to one instance updates every future collaborator.

## References

- https://hermes-agent.nousresearch.com/docs/user-guide/features/tool-search
- Installed code: `tools/connectors/gateway/config.py`
- MCP transport: `references/native-mcp.md` in this skill
- Product routing: `unitalk` skill, `references/apps.md`

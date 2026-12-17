# Unitalk container deployment worker

The headless Linux container supports Personal's `/api/hermes-deployments/v1` protocol. The
`unitalk-deployment` s6 service is opt-in with `UNITALK_DEPLOYMENT_WORKER=1`. It uses the
Pool Manager's container `UNITALK_API_KEY` and its SHA-256 fingerprint `LITELLM_KEY_ID`.
Container startup leaves the service down without a valid pair. A rejected session backs off
without claiming work.

For an authorized test instance, mount `/etc/hermes/unitalk-deployment.json` read-only,
owned by root and readable by `hermes`. Set the exact Convex `.convex.site` HTTPS origin and
the production-shaped public JWKs for this **test** deployment:

```json
{
  "origin": "https://example.convex.site",
  "keys": [{"kid": "test-2026", "kty": "OKP", "crv": "Ed25519", "x": "<base64url-encoded public key>"}]
}
```

Mount the approved wheelhouse read-only at `/etc/hermes/unitalk-deployment-wheels`. It contains
the wheels for the pinned requirements and their dependencies, built for the image's Python
and architecture. PM prepares a fresh profile-local environment from these wheels without an
index or source builds. For Equinet the supported profile IDs are the three exact package IDs
in its release catalog. A1 is applied first. `initialize` and `check` are fixed offline SQLite
operations. Missing local provider configuration yields `applied / configuration_required`.
A standalone skill requires a pre-existing named profile; v1 applies only the optional
boolean `enabled` setting and refuses an existing skill with that name.

## Receipts and recovery

Keep `<default Hermes home>/.unitalk-deployment/` on the persistent volume. `receipts.db`
holds terminal receipts and write fences. The worker retries pending acknowledgements before
claiming work. HTTP 404 or 409 fences the receipt for inspection without blocking unrelated
jobs. An interrupted write reports `needs_reconciliation` and is never applied again by
replaying that job. Once a verified profile update starts, an `applying` ownership record also
blocks further changes to that profile until it is reconciled.

Use the ownership record and `backup-<job-id>/` to inspect a partial update. The backup holds
previously managed files, and the applying record holds the old runtime path and old/new file
inventory. To roll back, pause deployment activity for that instance, restore the prior
managed files and runtime link, and remove only files introduced by the failed job after
verifying local ownership. Preserve `config.yaml`, `.env`, SQLite, and other local state.
For a standalone skill, use the normal Skills Hub uninstall path if the hub recorded it, and
restore only the skill's `enabled` value if it changed. Reconcile the result with Personal
using the original job and lease IDs. There is no automatic rollback or application replay
after an interrupted write.

The worker never calls gateway start, profile service registration, or a business workflow.
Enrolling an instance, publishing its control-plane configuration, and rolling the image are
separate deployment operations.

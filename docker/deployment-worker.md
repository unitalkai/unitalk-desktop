# Unitalk container deployment worker

The `unitalk-deployment` s6 service starts by default in the headless Linux container. It
uses the Pool Manager's container `UNITALK_API_KEY` and its SHA-256 fingerprint `LITELLM_KEY_ID`.
Container startup leaves the service down without a valid pair. A rejected session backs off
without claiming work.

When the container supplies the matching key pair and `OPENAI_BASE_URL`, every Hermes profile uses
those three startup values, including the default profile and profiles created locally. They are
available to credentialed profile processes without being copied into profile `.env` files. Recreate
the container with updated environment values to rotate them; no profile reinstall is needed.

The fixed origin is `https://unitalk.ai`, where Personal forwards
`/api/hermes-deployments/v1` to its Convex backend. The authenticated HTTPS session supplies
the public Ed25519 job-verification key; jobs still have to pass signature verification. The
worker needs no feature flag or local trust JSON. Use a new signing `kid` when rotating keys.
On session requests the worker reports the installed Hermes base version in `X-Hermes-Version`.
Intranet uses it to check release compatibility after enrollment.

New Equinet releases include their pinned Python wheels in the verified archive. PM builds a
fresh profile-local environment offline from these wheels; they do not become profile files.
Use the bundled releases with the updated Linux/amd64 image (CPython 3.14). Older Equinet
releases still look for the read-only mount at `/etc/hermes/unitalk-deployment-wheels`.
For Equinet the supported profile IDs are the three exact package IDs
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

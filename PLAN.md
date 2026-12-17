# Hermes: apply approved Intranet profile and skill deployment jobs

Implement this plan in `/root/apps/unitalk-desktop`. This is the headless Hermes Linux container, not an Electron feature. Read `AGENTS.md`, `plugins/AGENTS.md`, and applicable area instructions. Keep this first-party module at the plugin edge plus the Unitalk container bootstrap.

## Dependencies and handoff

- **Wire protocol, signing, catalogs and authorization:** `/root/apps/unitalk-personal/PLAN.md` is authoritative for v1. Start with a local fake server and a shared protocol fixture. Agree signing and failure fixtures with Personal before integrating.
- **Equinet release layout, SQLite and readiness:** `/root/apps/unitalk-customer-profiles/PLAN.md`. Use a small local distribution fixture until the three real artifacts are available. Align the fixed readiness and initialization commands with that repo. Package-specific workflow logic belongs there.
- **Pool:** the existing image rollout makes the worker available. `/root/apps/pool-manager/src/provision.rs` already supplies `LITELLM_KEY_ID` and the actual key as `UNITALK_API_KEY`; `/root/apps/unitalk-personal/convex/agentsPool.ts` records the claim. No new long-lived container credential or pool API is needed for v1.

## 1. Run one worker per container

Start the supervised outbound worker by default in the Unitalk image using the existing `docker/s6-rc.d/` pattern. Run as the unprivileged Hermes runtime. Use the existing startup-env accessor for the **container** `UNITALK_API_KEY` and `LITELLM_KEY_ID`; a profile-local override is not a valid identity. Check the ID matches the hash of the key locally. Use `https://unitalk.ai` as the fixed control-plane origin, with TLS verification, no redirects, and bounded requests/polling with backoff and jitter. Receive the job-signing public keys from the authenticated session at that origin. Keep credentials and public keys out of profile configuration, installer subprocess environments and logs; hold the short-lived deployment token in worker memory. Ship the worker without offering an inbound route or model tool.

**Done when:** A configured worker starts once without a dashboard or conversation, obtains a scoped session with a fixture server, and polls; absent or rejected credentials leave it idle.

## 2. Verify and apply one approved job

- Verify the compact signed job against the worker trust configuration, then match its target to the authenticated session and enforce version, scope and expiry. Fetch only the same-origin job artifact route. Verify the SHA-256 **before** extraction; use bounded staging and Hermes's safe archive/file tooling. Reject traversal, links, unexpected file types and excess size. Match the extracted `managed-deployment.json` identity and allowed settings to the job. Build named-profile paths with Hermes's profile resolver and explicitly bind that profile's context.
- Reuse `hermes_cli/profile_distribution.py` for profiles. It accepts a staged local directory with `distribution.yaml`, rejects `default` as a distribution target, and preserves user settings on its update path. Add the smallest generic adapter needed for a verified staged **update**: the existing update reloads the old manifest source, while `install --force` can replace config. Preserve local credentials, runtime data and unmanaged skills. Refuse unexpected conflicts with unmanaged profiles.
- Reuse Hermes's skill quarantine/scan/install path and per-profile configuration helpers for approved standalone skills. Support the v1 `enabled` setting through the existing skill toggle. Any other setting must also have an explicit adapter in the worker for that approved package. No arbitrary repository URLs, paths, shell commands or YAML patches from the job. Use normal next-session skill activation. Provision only the verified release's supported dependencies with the fixed installer; never pass the management credentials to package code.
- Preflight package compatibility, dependencies, and storage before changes. Serialize work per instance and coordinate with existing local profile/skill mutation locks where available. Record the job ID and local phase durably outside distribution-owned files, verify resulting config and readiness, and report a structured receipt. If acknowledgement is lost, resend the recorded result. A partial write that cannot be verified must report `needs_reconciliation` rather than blindly replay. Design rollback around managed files and applied settings while keeping SQLite and other user state intact.

**Done when:** On a temporary Hermes home, the worker performs a fresh profile install, an update preserving settings/data, and a selected standalone skill install. Fixture tests cover wrong target, expired job, wrong signature/digest, invalid artifact, lost acknowledgement and concurrent/repeated delivery. Installation neither restarts the container nor starts profiles, schedules or outreach.

## 3. Integrate

Pass the implementation revision, worker rollout flag/configuration, supported protocol version and fixture results to Personal and the Equinet repo. Use the existing image rollout process for the first enrolled test instance when authorized; report the installed distribution versions and readiness through the v1 result route. Do not deploy a production image or run live business workflows as part of implementation.

> CURRENT: [Production activation PASS and manual Render release handoff](production-render-release.md). Preparation-stage pending/blocker statements below are historical.

# Novely — Render Free deployment candidate

> Current authority/status: [owner-approved pilot and activation result](production-owner-activation.md).
> The owner replaced independent review and accepted the stated budget/risks.
> Technical activation failed and was recovered; do not deploy yet. Earlier
> pending-review statements below describe the preparation phase.

Publication closeout: the owner accepted the candidate and 83/83 test evidence
for commit/push on the integration branch. See the concise
[independent-review packet](production-independent-review-summary.md). This
publication approval does not approve the baseline, pilot budget or activation.
Preparation-time working-tree statements below describe the earlier task.

02/12/2026. **Local candidate PASS; Production activation/deployment BLOCKED by
review and pilot-budget approval.** No cloud SQL, secret reads, Render service
creation, Vercel change, merge, commit or push performed in this task. Git fetch
was the only remote repository operation. No paid resource is proposed.

## Current decision and connection contract

Render Free is the selected hosting for this student demo. It supersedes the
VPS suggestion and pool5/no-overlap proposal in the earlier preparation report.
Supabase Production and the current Vercel website remain in place.

| Setting | Candidate |
| --- | --- |
| Steady state | One Render service, one instance, one Node process |
| Physical pool | max1/min1, existing singleton and full per-socket admission |
| Redeploy/restart | Budget two concurrent instances, each pool1 |
| Aggregate runtime allocation | 2 PostgreSQL sessions; role connection limit2 |
| Role | `novely_runtime_prod`, no superuser/BYPASSRLS/INHERIT |
| Acquisition / admission / execution | Unchanged 12s / 6s / 5s |
| Local/Staging | Unchanged pool5, profiles and security checks |
| Ingress | `PRODUCTION_BUSINESS_INGRESS=closed` by default |
| Health | `/api/v1/health` liveness; `/api/v1/health/ready` full admission + read-only probe |

Render starts the replacement while the old instance still runs, and signals
the old process after traffic switches. Restart also creates a replacement.
Choose the workspace's overlapping-deploy policy **Wait**, disable auto-deploy,
and permit only one operator-triggered deployment at a time. Wait until the old
instance has fully stopped before another deployment. Do not start a second
service, Local Production process, shell probe pool or autoscaler with this role.
The limit2 is a database backstop: a third connection fails; it does not make an
unexpected third instance healthy or prove Supavisor client counts.
[Render deployment lifecycle](https://render.com/docs/deploys#zero-downtime-deploys).

The Production config, verifier, unapproved manifest budget and access SQL all
use this contract. Recovery drops only the same net-new role/security objects;
it needs no pool-size-dependent grant changes. Existing `novely_backend` stays
read-only. No change to policies, function bodies, canonicalization, platform
trust rules, TLS, bucket settings or Staging verifier was needed.

## Resource evidence and limited pilot proposal

Reuse the protected receipts under
`C:/Novely_Backups/final-production-20261202T110926631Z/` and the PC02.3A report.
Do not repeat backup, metrics collection or the complete cloud audit now.

Postgres max60, reserved3+0 gives ordinary ceiling57. Dashboard pool15 per
user/database and max clients200 are configuration evidence, not measured spare
capacity. Prior snapshots were 7/60, 9/60 and RO5 thirteen client backends;
the visual peak below15 is not an exact historical maximum. Assuming operating
margins10 database/20 clients, the **proposed**, not approved, bounds become:

```text
all other database allocations + 2 + 10 <= 57    => other allocations <=45
all other shared-client allocations + 2 + 20 <=200 => other allocations <=178
```

Compared with pool5, steady state reserves one session and redeploy reserves two.
This reduces the allocation; it does not establish a memory-per-connection
measurement or an all-project peak. Verified shared Supavisor usage remains
unavailable. Metrics showed commitment100.10–101.32% of CommitLimit, swap activity,
and no observed OOM increment during four samples. **Memory/capacity is not PASS.**
Keep the previous conservative memory criterion as unmet; do not relabel it safe
because pool1 was selected.

Shortest zero-cost decision: the owner and independent reviewer may explicitly
accept a **limited demo pilot with these known evidence gaps**, instead of
claiming measured capacity PASS. Otherwise hold activation until adequate
headroom evidence exists. This risk acceptance is still missing. The future
manifest status `APPROVED_REVIEWED_RENDER_PILOT` means that precise reviewed pilot,
not approval of unrestricted Production capacity.

Proposed pilot: one invited tester/browser, one mutation at a time, one15-minute
supervised window; no load tests, bot traffic or background keep-alive service.
Warm using a single readiness GET before the demo. Inspect existing Render logs
and Supabase Dashboard manually at start/end; no new monitoring system.

Stop on admission drift, unexpected process/connection overlap, connection-limit
errors, repeated readiness failure after wake, DB transaction/acquisition errors,
any new OOM, sustained worsening swap/memory, incorrect counters/privacy, or an
unknown mutation outcome. Do not replay an unknown mutation. Suspend the Render
service to stop ingress immediately, reconcile read-only, and preserve the old
website. Merely deploying `closed` is not an instantaneous stop: the old process
can continue to serve until handover/drain completes. Any reopening needs the
same approved pilot conditions. No automatic upgrade or payment is allowed.

## Backup and independent attestation

Reuse the public21-table backup/Local restore PASS and its protected receipts:
12,233 rows,21/21 data manifests,10/10 sequence states. This is a business-schema
backup, not a whole Supabase project or Storage-object disaster recovery backup.
The isolated clone was cleaned up. Do not restore into Production. A fresh drift
check in the actual activation window still has to bind the approved baseline;
backup freshness must be accepted for that window rather than assumed forever.

Reviewer packet:

- `database/proposals/final-production-attestation-candidate.json` with backup,
  source-derived CHECK comparison, function/platform provenance and candidate
  hashes. Earlier receipt source SHAs are distinct from current candidate source.
- `database/proposals/pc02-3a-candidate-review.json`: exact candidate SQL bytes and
  historical reviewed hashes. Only the access candidate hash changed for limit2.
- Runtime diff, `render.yaml`, Production policies and existing trust/canonical
  tests. No blanket platform-role whitelist; the exact administrative membership
  and all untrusted capability paths remain required.

Minimum independent signed review receipt must identify reviewer/time, final
candidate commit or complete artifact digest inventory, evidence receipt hashes,
accepted CHECK semantics and six CRLF/LF-only comparisons, CLI administrative
provenance, exact management edge, preserved-security digest, SQL/recovery
hashes, and the pool1/two-instance pilot decision with memory/client limitations.
Store the signed receipt outside Git. Review the candidate first, then bind its
approved values in the trusted manifest through a separately reviewed change.
Do not copy observed hashes into a trusted plan without that review.

`production-plan.json` and both attestation candidates remain **PENDING**;
the old trusted SQL/schema hashes have not been overwritten. Runtime refuses to
open a TCP connection until the full reviewed manifest is complete. Updating the
proposal's numeric budget or hash inventory is not an approval.

## Render service setup — execute only after the checkpoint below

Use the existing GitHub repository `heimingtou/Novely`. Publish the reviewed
candidate on its integration branch only after authorization; the present local
changes are not yet available to Render. Do not merge into main to obtain a
Render deploy. Root `render.yaml` is the configuration candidate, not an action
already executed against Render.

Create **New → Web Service**, connect that repository, choose the approved commit
on `integration/backend-be01-be06`, Runtime Node, region Singapore, **Free**,
Root Directory empty. Enter:

```sh
# Build, from repository root; no DB access/migrations/seeds.
npm ci --prefix backend --include=dev && npm run build --prefix backend && npm prune --prefix backend --omit=dev
# Start one Node process, no watch/cluster.
npm start --prefix backend
```

Set Auto-Deploy **Off**, health check `/api/v1/health/ready`, shutdown delay20s,
`NODE_VERSION=24`. Let Render supply `PORT`. Keep the root `database/proposals/`
and `backend/scripts/sql/` files: admission verifies their exact bytes. Do not
choose Root Directory `backend`, add a pre-deploy migration, attach a disk or
create Render Postgres. No shell/one-off job is required on the Free instance.
Alternatively create a Blueprint from the reviewed root YAML with the same
settings; creation itself triggers deployment, so do not do it before approval.

For a strict zero-cost workspace, use Free resources without a payment method.
Do not reuse a paid/billable workspace without a verified no-overage arrangement.
Render can charge excess bandwidth/build usage when a payment method is present;
without one it suspends services/disables builds. No keep-alive cron, paid
maintenance mode, custom paid domain, upgrade or additional instance is needed.
[Free limits](https://render.com/docs/free),
[Blueprint configuration](https://render.com/docs/blueprint-spec).

Upload the reviewed public CA file as `prod-ca-2021.crt` in **Environment → Secret
Files**; `DATABASE_CA_FILE=/etc/secrets/prod-ca-2021.crt`. The source pins its exact
hash and hostname. Do not disable TLS verification.
[Render secret-file paths](https://render.com/docs/configure-environment-variables#secret-files).

Environment checklist is exactly `backend/.env.production.example` plus
`NODE_VERSION`; the YAML marks credential values `sync:false`. `DATABASE_URL`
must contain only the new runtime's encoded password and the pinned Session
Pooler target. `AUTH_SECRET` must equal the existing Production Next server-only
secret, not a new random value. Storage keys remain server-only, same Production
project; avatars/covers buckets remain2MiB, application cover limit768000 bytes.
No admin credential or Staging env file enters Render. No secret goes into Git,
build commands, logs or chat. Old-image deletion stays disabled.

Record the **actual Render-assigned HTTPS origin** and review it before setting
the Next BFF URL and exact server-only allowlist. No wildcard or invented domain.
This task does not read or overwrite the real env files.

## Cold start, session and website preservation

Render Free sleeps after15 minutes idle and waking takes about a minute. Managed
HTTPS is supported. BFF Production now waits up to90s; Staging stays30s. The
request is sent once; no mutation, follow toggle or unknown commit is retried.
Rendering/build phases and the Vercel function deadline may still end a request
earlier. Before any later Vercel switch, confirm that deployment's actual function
duration and allow90s plus response overhead, or accept explicit cold failures
and warm readiness before demo. This source timeout does not change Vercel's
settings or promise successful offline/cold writes.
[Render wake behavior](https://render.com/docs/free#spinning-down-on-idle),
[Vercel duration](https://vercel.com/docs/functions/configuring-functions/duration).

Cookies, real session, no-store, exact Origin/CORS checks and existing error
mapping remain unchanged. No UI/component/chatbot source was edited. Public reads
still omit the session cookie. The ingress flag only controls candidate traffic;
CORS remains a CSRF boundary, not an access firewall.

Fetched `origin` successfully. HEAD is
`1fb980372738e963595138d1e4c9e5734a65a202`; fresh main is
`1fc11e7274fc26373a2001aef8476993324af241`, merge-base
`9a5aeea4086e829482717de337a43c17e43a9378`. Main-only commits are
`c5d18e7` (header home), `f241003` (hero colors), `1fc11e7` (PR39 merge).
The12 changed paths include chatbot, Homepage/Navbar/search/styles/i18n, API
novels, catalog/novels services and a rate-limit helper. They are untouched and
remain live on main. Before any future frontend cutover, reconcile these changes
on the integration branch with review, especially the two services and API route;
do not overwrite them with the older adapters or bulk ours/theirs. Backend-only
Render preparation does not require changing the current website.

## Activation and recovery commands — gated operator sequence

These reference the existing SQL proposals and runbook, not a new executor. They
are **not currently executable end-to-end**: trusted hashes/attestation are
pending and the access SQL intentionally refuses its unresolved baseline token.

After the single approval checkpoint, the operator prepares reviewed external
copies, substitutes only the independently approved baseline token, and records
their new file hashes before execution. Pin libpq `PGHOST`, `PGPORT=5432`,
`PGDATABASE=postgres`, `PGUSER=postgres.sctbtzvlzrhrhqveceln`,
`PGSSLMODE=verify-full`, reviewed `PGSSLROOTCERT` and a process-only password loaded
from the protected audit env. No password in the command line or psql history.

```text
psql -X --no-password -v ON_ERROR_STOP=1
\conninfo
BEGIN;
SET LOCAL statement_timeout='15s';
SET LOCAL lock_timeout='5s';
SET LOCAL novely.pc02_3_project='sctbtzvlzrhrhqveceln';
-- Set novely.pc02_3_verified_baseline to the independently approved digest.
-- Fresh target/TLS, preserved-security, trust and minimal drift gates MUST PASS.
\i <protected-reviewed-access-copy.sql>
-- Run the reviewed exact candidate/admin/preservation gates in this transaction.
-- On failure: ROLLBACK immediately. Never wait with an open transaction for chat.
-- COMMIT only after those gates and separately approved runtime-secret provisioning.
-- Unknown COMMIT: stop and independently reconcile; never replay.
```

The gate comments are mandatory executor steps in
`docs/pc02-3-production-cutover-runbook.md`, not evidence of a successful apply.
Keep role NOLOGIN until credential provisioning is approved; generate/store its
password outside Git. Independent runtime LOGIN acceptance happens **after** the
role commit, using one physical pool1 and full real Production admission. Close
all Local probes before Render starts. Never use postgres as HTTP runtime.

Deploy closed-ingress candidate, obtain health/ready200 and confirm business
requests503. Only then may a separately approved change set ingress to `pilot`.
This opens the public candidate API; Origin is not an invitation/auth wall for
guest endpoints. Keep the limited pilot supervised and suspend on unexpected
traffic. Do not silently call live mutation tests read-only or run the complete
Staging suite on Production; the execution approval must specify permitted pilot
writes and exact synthetic cleanup. Preserve all manual data and historic views.

Recovery uses the same protected session/target gates, after suspending candidate
traffic and draining **both** overlapping instances:

```text
BEGIN;
SET LOCAL novely.pc02_3_project='sctbtzvlzrhrhqveceln';
SET LOCAL novely.pc02_3_recovery_reviewed='exact-net-new-inverse';
-- Verify exact candidate and dependencies first; no unrelated sessions/objects.
\i database/proposals/pc02-production-recovery.sql
-- Require preserved baseline comparison PASS before COMMIT; otherwise ROLLBACK.
```

Do not DROP OWNED/CASCADE, broadly revoke, change platform memberships or repair
counters. Security inverse does not undo valid business writes after activation;
do not restore the archive over the running Production DB. No Vercel change is
part of initial activation/recovery; the existing website stays in service.

## Targeted verification and files

**83 unique targeted tests PASS**, none skipped:

- 54 Production config/verifier/BFF/ingress tests. Synthetic metadata/TLS cases
  are unit evidence, not a live Production admission claim.
- 5 real Local pool1 tests (including parent), unchanged actual Social privilege
  verifier: cold/concurrent transactions, saturation, idle retention, replacement,
  fail-closed rejection, four views and unknown-commit no-replay.
- 24 SQL/inverse and exact platform-management-guard tests (including parents):
  restricted LOGIN, role limit2 allowing two sessions and denying a third,
  Auth/Writer/Social/Library workflow regression and preserved metadata recovery.

The SQL fixture initially failed because Supabase auto-management membership is
absent on Local PostgreSQL. The Local-only translation now requires **zero**
memberships; the original exact Production guard is separately executed against
positive/negative synthetic catalogs. No Production SQL membership guard was
relaxed. Fixture databases/roles were cleaned up by the existing helpers.

Backend offline Prisma build PASS, modified BFF ESLint PASS, Node syntax checks
PASS, `git diff --check` PASS. PowerShell blocked the npm.ps1 shim; `npm.cmd` ran
the existing build successfully without changing execution policy. No fresh
cloud audit, backup, remote admission or full BE01–BE06 suite was repeated.
Render's server-side Blueprint validation/build and real container readiness
remain untested until account access and approval; source assertions are not
reported as a successful Render deployment.

Changed/new files: Production config/env/database verifier/manifest, app ingress,
Production env template and deployment contract; access SQL (limit only), review
inventory and final attestation candidate; BFF transport; four existing targeted
test files and platform fixture, new Render HTTP/config tests and pool1 Local
test; root `render.yaml`; this report, handover, cutover runbook and final
preparation cross-reference. No dependency or lockfile change. Prior uncommitted
preparation files were retained. Nothing staged; `Microsoft/` untouched.

Exact candidate paths (including the three preparation artifacts already present
before this task):

```text
BACKEND_HANDOVER.md
backend/.env.production.example
backend/deployment.json
backend/production-prep-tests/bff.test.js
backend/production-prep-tests/config-admission.test.js
backend/production-prep-tests/platform-trust.fixture.js
backend/production-prep-tests/render.test.js
backend/production-prep-tests/sql-local.test.js
backend/production-prep-tests/verifier.test.js
backend/social-tests/render-pool.local.test.js
backend/src/app.js
backend/src/config/database.js
backend/src/config/env.js
backend/src/config/production.js
backend/src/database/production-plan.json
backend/src/database/verify-production.js
database/proposals/final-production-attestation-candidate.json
database/proposals/pc02-3a-candidate-review.json
database/proposals/pc02-production-access.sql
docs/final-production-preparation.md
docs/pc02-3-production-cutover-runbook.md
docs/production-independent-review-summary.md
docs/render-free-production-preparation.md
render.yaml
src/server/backend-auth-user.js
```

## One required checkpoint

Provide together, without sending secrets in chat:

1. Independent reviewer identity and signed baseline/trust/SQL/source receipt.
   Keep trusted manifest PENDING until that approval is independently recorded.
2. Owner/reviewer decision on the two-session budget and limited15-minute pilot,
   explicitly accepting or rejecting current memory pressure and unavailable
   shared-client/peak evidence. No measured-capacity PASS is claimed.
3. Render account/workspace GitHub access, confirmation Free/no payment method,
   operator and actual assigned origin when created; a secure route for existing
   AUTH_SECRET/Storage keys and new runtime credential. Account/service access
   has not been supplied to this tool session; do not send secrets in chat.
4. Approval to publish the reviewed integration candidate, apply the reviewed SQL
   and provision runtime LOGIN, deploy **closed** first, then execute the specified
   limited pilot after readiness PASS. No implicit authorization to merge main
   or switch Vercel. Frontend cutover still needs main reconciliation and origin/
   duration verification after the backend is working.

These are the remaining gates, not requests to repeat already accepted tests or
backup. Until resolved: **no activation/deployment and business ingress closed**.

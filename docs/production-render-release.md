# Novely — Production activation PASS, Render deployment handoff

02/12/2026. Branch `integration/backend-be01-be06`; reviewed source base
`4232261d1bab547babc5d1b311bad5e37e1d4d45`. The containing release commit includes
the owner-review contract, unchanged strict technical gates and tested runtime fix.

| Gate | Actual result |
| --- | --- |
| Owner authority / pilot budget | Accepted explicit owner instructions; no invented independent reviewer |
| Local executor | Actual source orchestration success/recovery with synthetic I/O PASS; connect/end once; three bounded-auth controls PASS |
| Real PostgreSQL Local | SQL/access/inverse10 tests PASS; native SCRAM LOGIN, username, URL/env parsing PASS |
| Existing runtime fix evidence |45/45 targeted cases retained; no full suites/audit/backup repeated |
| Fresh Production drift gates | PASS READ ONLY/TLS/ROLLBACK, exact catalog/trust/preservation, statistics/Storage conditions |
| Controlled SQL / credential | PASS, confirmed COMMIT; no business-data DML or old-role privilege changes |
| Direct runtime LOGIN | PASS, verified TLS + READ ONLY/ROLLBACK |
| Pooler LOGIN | First28P01, second PASS after5s; same password, no circuit breaker |
| Full real Production admission | PASS; singleton connection admission4026ms, unchanged6s deadline |
| Actual singleton startup | PASS5832ms including initialization |
| HTTP on localhost against Production | health200, ready200, business503/PRODUCTION_INGRESS_CLOSED |
| Cleanup | All probe/harness pools closed; no fixture/business data created |
| Render HTTPS | PENDING manual Dashboard deployment; not falsely reported as deployed |

Technical checks unchanged: exact target/role/PG17/TLS, 21 tables,45 policies,
156 column actions,13 DELETE rights,15 functions, zero sequence rights, owner/body/
settings/ACL/capability checks and preservation of `novely_backend`. Pool1 per
instance, role limit2 for deployment overlap, acquisition12s/admission6s/execution5s.
CLI operator provenance and capacity/memory limitations remain acknowledged for
the supervised pilot; this is not a full capacity PASS.

Protected receipt:
`C:/Novely_Backups/production-owner-activation-20261202T150309185Z/attempt-05/activation.json`.
Earlier failed attempts remain intact. Owner authorization is transcribed from
actual user instructions, not signed by Codex as an independent reviewer.

## Render Dashboard

1. New → Web Service → GitHub `heimingtou/Novely`; branch
   `integration/backend-be01-be06`, verify the published release SHA.
2. Node24, Singapore, **Free**, Root Directory empty, Auto-Deploy **Off**.
   Workspace overlapping deploy policy **Wait**. No paid resources/payment method,
   extra process/service, migration/pre-deploy command or persistent disk.
3. Build and start exactly:

```sh
npm ci --prefix backend --include=dev && npm run build --prefix backend && npm prune --prefix backend --omit=dev
```

```sh
npm start --prefix backend
```

4. Health Check `/api/v1/health/ready`; shutdown20s if exposed. Let Render provide
   PORT. Import **outside-Git** `C:/Novely_Backups/novely-render-production.env`
   into Environment; it contains server secrets and the new runtime URL, never
   paste its contents in chat/Git/logs. Local runtime copy remains at
   `C:/Novely_Backups/novely-production-runtime.env`. Both files have restricted ACL.
5. Add Secret File `prod-ca-2021.crt` from the reviewed `D:/prod-ca-2021.crt`;
   runtime path `/etc/secrets/prod-ca-2021.crt`. Keep exact bytes/pinned SHA.
   If creation UI lacks Secret Files, add it immediately in Environment after
   creation and redeploy; missing CA must keep readiness failing closed.
6. Deploy the release, retain `PRODUCTION_BUSINESS_INGRESS=closed`. Require actual
   HTTPS health200 and ready200, while `/api/v1/novels` returns503 with ingress
   closed. Supply the assigned HTTPS URL/deploy SHA for verification; no wildcard
   or invented origin. Cold start can take about a minute; no mutation retries.

Do not open pilot traffic, change Vercel/BFF, merge main, rotate credentials or
upgrade plans as part of this handoff. Keep existing website/chatbot unchanged.
If deployment fails, use logs to fix configuration without bypassing admission,
TLS or health checks. Suspend candidate immediately for pilot stop criteria;
an env change waits for redeployment/old-instance drain.

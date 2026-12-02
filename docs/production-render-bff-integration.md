# Production Render / Next BFF integration — 2026-12-03

Status: source integration PASS; ready for draft PR review. Production cutover has not been performed. Render business ingress remains `closed`; Vercel configuration and main are unchanged.

## Source integration

- Integration parent: `8bbee61ebb010e41a82a3b4bb28d19c40b77229c`.
- Fresh `origin/main`: `1fc11e7274fc26373a2001aef8476993324af241`; merged normally into `integration/backend-be01-be06`.
- Resolved conflicts individually in `src/server/services/catalog.js` and `novels.js`: retained Express public reads, inclusive pagination, no session forwarding, main's unaccented title/slug search and public username fallback, with the new search-page DTO `{ items, matchedBy, authorName }`.
- Existing `/api/v1/novels` gains bounded `slugQuery` / `authorQuery` filters solely to preserve main's search behavior. Author lookup selects only `user_id, username`, at most 20, with parameter binding; all returned novels remain published. No new endpoint, database object, grant or admission change.
- Main's Homepage, HeroCarousel, chatbot UI/provider/library/route, chatbot rate-limit helper and CSS are preserved. Navbar retains the already accepted logout-then-redirect behavior; translations retain both main and BE01–BE06 keys. No chatbot credential changes.

## Dependency security

| Finding | Exposure | Minimal correction |
| --- | --- | --- |
| [Zod High](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) | Direct runtime validation in Express and Next; oversized invalid collections can exhaust memory. Existing request limits help, but do not replace the patch. | `4.6.5` → `4.6.7` in both packages/locks. |
| [cross-spawn Critical](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) | Transitive Prisma/dev tooling, Windows command spawning with untrusted arguments. Render Linux HTTP runtime is not the vulnerable execution path. | Lockfile update `7.0.6` → `7.1.2` in both trees, within dependency ranges. |
| [Effect High](https://github.com/advisories/GHSA-7589-6fvf-x4pw) | Additional frontend Prisma configuration tooling finding; not an HTTP runtime dependency. | Reuse backend's existing scoped `@prisma/config@7.10.1` override to `effect@3.22.5` in root. |

Final `npm audit`: backend **0 vulnerabilities**; frontend **0 High/Critical**, 7 Moderate reports from the dev-only TypeScript ESLint → minimatch chain. `npm audit --omit=dev`: **0 vulnerabilities for both runtime trees**. The remaining tooling chain currently requires a newer major minimatch range; no forced override or unrelated lint-stack upgrade was introduced. No `npm audit fix --force` or framework upgrade.

## Verification

- Scoped BFF/Auth/User/Library/Social/Writer/search/chatbot adapter regression: **28/28 PASS**, synthetic HTTP only. Checks exact Render configuration, secure cookie mirroring, existing JWT/cookie flow, Origin denial, no-store, public cookie omission, no mutation retry, search DTO/fallback and account isolation.
- Authentication Local suite: **20/20 PASS**, including registration validation/rollback, old hashes, JWT interoperability, cookie/session and authorization.
- Catalog Local suite: **10/10 PASS**, isolated disposable PostgreSQL and restricted LOGIN, including real SQL title/slug OR matching, author filtering, published/draft privacy, invalid/duplicate parameters, pagination and existing homepage rankings. Fixtures cleaned by suite teardown.
- Next production build PASS. Initial sandbox attempt could not fetch Google Fonts; network-enabled retry succeeded, without source workaround or environment changes.
- Backend Production Prisma generate/build PASS; no database connection.
- Full `eslint src`: **0 errors**, 3 existing warnings: Library `<img>` twice and chatbot image missing `alt`. These UI files were not changed to silence warnings.
- Cached whitespace/conflict/secret review before commit; only source, lockfiles, template, tests and this report belong to the release. `Microsoft/`, credentials, receipts and logs excluded.
- No Production/Staging DB connection, cloud mutation, activation, credential read/rotation, Vercel change or ingress change in this task. Production end-to-end browser writes remain pending the coordinated cutover; offline/Local PASS is not a claim that closed business endpoints are enabled.

## Configuration and coordinated cutover

1. On **Render**, manually deploy the integration release that accompanies this report (contains search compatibility and dependency patches). Keep existing build/start commands, CA secret file, trusted hash, runtime credentials, pool1/role limit2 and `PRODUCTION_BUSINESS_INGRESS=closed`. Wait for health/readiness 200. Do not create a second service, scale out or rotate secrets.
2. The team leader reviews the draft PR into `main`. Do not merge while ingress is closed without a coordinated deployment window: the new BFF correctly returns the backend's closed-ingress error. Vercel automatic deployment from main requires an explicit merge decision.
3. For the **next approved Vercel Production deployment**, configure only these server-side variables (template: `.env.production.example`):

   ```dotenv
   NOVELY_INTEGRATION_PROFILE=production
   NOVELY_BACKEND_URL=https://novely-d33y.onrender.com
   NOVELY_BACKEND_ALLOWED_ORIGINS=https://novely-d33y.onrender.com
   CORS_ORIGINS=https://novely-two.vercel.app
   ```

   Keep the existing Production Supabase URL `https://sctbtzvlzrhrhqveceln.supabase.co`, publishable/server keys, `AUTH_SECRET`, `KEY` and `VITE_API_URL`. Verify privately that Render and Next use the same existing `AUTH_SECRET`; never paste it into review/chat. Backend URL must have no trailing slash. Do not put backend/database/Storage credentials in `NEXT_PUBLIC_*`. Preview/custom origins are intentionally outside the Production Origin allowlist.
4. At the separately approved cutover window, warm Render via readiness first, explicitly authorize changing ingress to `pilot`, and coordinate main merge/Vercel deployment with the team leader. Do not run two frontend write paths in parallel for testing. This task performs none of those actions. Production cookie stays `novely_session`, Secure/HttpOnly/SameSite=Lax, host-only on the website, mirrored server-side from Express; the browser does not need a cross-site Render cookie.
5. After deployment, check homepage/search/chatbot and existing-session continuity, then the agreed limited-pilot smoke. Respect the accepted two-session pilot and existing stop criteria. If readiness/admission fails, unexpected write errors/unknown commit appear, or resource pressure exceeds the pilot limits, stop new business traffic and coordinate frontend rollback. Do not rerun database activation or retry uncertain mutations. Restore the prior Vercel deployment/config together if rolling back BFF source.

Render Free may sleep; BFF waits at most 90 seconds and never retries a mutation. Vercel's own function deadline may be shorter: warm readiness before the demo and reload public reads only after readiness succeeds. No cold-start or capacity guarantee was added.

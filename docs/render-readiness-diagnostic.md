# Render readiness diagnostic patch

CA fix after confirmed Render log: Production now applies exactly
`pem.replace(/^\uFEFF/,'').trim().replaceAll('\r\n','\n')+'\n'` before the
mandatory trusted SHA256 comparison, then passes those same verified bytes to
TLS/downstream admission. Hash, certificate validity, hostname and
rejectUnauthorized remain unchanged.15/15 targeted checks PASS, including
missing/extra newline, wrong certificate, modified signature and downstream hash.
Earlier diagnostic-only behavior below is historical; no database/Render change.

03/12/2026, follow-up to release e922d216. No activation, password/role changes,
database audit, TLS bypass or health-check-path change.

Confirmed source issue: Prisma/config initialization is lazy. CA/config failures
occur before the initialization try/catch, then readiness swallowed the exception
into a generic503. Listening on10000 only proves HTTP liveness. Initial readiness
may time out at2s while initialization continues; coalescing is retained. A
persistent configuration error cannot recover without fixing the configuration.

The patch logs one safe JSON line `[database] Readiness unavailable ...`, with
phase, allowlisted codes/stack frames and public certificate diagnostics. Repeated
identical failures are throttled60s. Client response remains generic503. No PEM,
arbitrary error messages, env values, URLs, password/key or SQL is logged.
Exact original CA SHA remains mandatory; diagnostic normalization comparisons
do not modify certificate bytes or authorize a mismatched hash.

| Log | Dashboard action |
| --- | --- |
| configuration / DATABASE_CA_INVALID / read_failed + ENOENT | Secret File name must be `prod-ca-2021.crt`; DATABASE_CA_FILE must be `/etc/secrets/prod-ca-2021.crt`, case-sensitive, no literal quotes or Windows path |
| hash_mismatch + lfOnlyWouldMatch=true | Copy introduced CRLF; restore exact reviewed LF bytes |
| hash_mismatch + trimAndLfWouldMatch=true | BOM/extra whitespace/missing final newline; restore exact reviewed file, not a new trusted hash |
| hash_mismatch, both comparison flags false | Wrong/duplicated/truncated certificate; recopy the reviewed Root2021 CA, not a leaf cert |
| provider_pending then admission completed | Normal lazy cold initialization; subsequent readiness still needs real read-only probe200 |
| pool-admission or read-only-probe error | Send the safe diagnostic line; do not change timeout, TLS, privileges or point health at liveness |
| ERR_MODULE_NOT_FOUND / ERR_DLOPEN_FAILED | Check generated transition client/Linux build output; do not copy Windows node_modules/generated artifacts into Render |

Expected CA:1367 bytes,23 LF separators, LF at EOF, no CRLF/BOM.
SHA256 `700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7`.
Use existing reviewed `D:/prod-ca-2021.crt`; never paste credential env into the
CA Secret File. Save env/file changes with a deploy; Save only does not update
the running process. Keep NODE_VERSION24, Root Directory empty, existing build/
start commands and `/api/v1/health/ready`, business ingress closed.

Targeted checks13/13 PASS: Linux-style path, exact hash and copy/paste drift,
missing/invalid/sensitive file handling, secret redaction, lazy pending/coalescing
and actual HTTP readiness response regression. No full suite or cloud audit.
Public GET health probes could not establish endpoint status from this tool
environment; no claim is made that the Render root cause has been observed.

Manual Deploy the diagnostic release on the integration branch and share only
the `[database] Readiness unavailable` JSON lines and any admission-completed log.
Those lines identify the next correction without credentials or a new audit.

> Current owner-review authority (02/12/2026): the owner replaced independent review and authorized the limited Render pilot; no reviewer name required. Attempt05 activation/runtime gates PASS, business ingress closed, Render deployment manual pending. See [release evidence/handoff](production-render-release.md). Identity/TLS/ACL/RLS/fingerprint/trust gates remain mandatory. Earlier failures/independent-review/pool5 requirements below are historical and superseded only as to authority/budget, not technical checks. SQL bytes remain unchanged.

# PC02.3 — Production runtime activation runbook candidate

PC02.2 chỉ chuẩn bị local. Tài liệu này **không cấp quyền chạy cloud**, tạo role,
deploy Express, merge main hoặc thay Vercel. D01–D08 là approval thiết kế;
activation cần review SQL/admission, phạm vi probes và approval thực thi riêng.
Giữ website `https://novely-two.vercel.app` và Supabase Production hiện có.

PC02.3A Final Resolution: hướng thiết kế D09–D12 và targeted READ ONLY supplement
đã được duyệt; **chưa duyệt activation**. Xem
[final blocker resolution](pc02-3a-blocker-resolution.md#9-final-resolution--d09d12).
`database/proposals/pc02-3a-candidate-review.json` chỉ là inventory CHƯA DUYỆT,
không được runtime import hoặc dùng thay trusted `production-plan.json`.
Ba SQL artifacts đã đổi guard local nên hashes cũ trong trusted plan cố ý chưa
khớp candidate. Review exact bytes/provenance trước khi cập nhật baseline;
không đổi APPROVED status/hash bằng công cụ tự động để vượt gate.

## Gate 0 — Review và điều kiện trước khi ghi

- [ ] Chốt hosting/HTTPS origin Express và cơ chế secret injection server-only.
  BFF đang `PENDING_HOSTING_SELECTION`; không điền domain giả/wildcard hoặc
  fallback localhost vào Production. Giới hạn một Backend instance, một pool.
  Chính xác một Node process/isolate tạo Prisma pool; không PM2 cluster, nhiều
  workers hoặc rolling overlap cùng role. Một instance hosting không tự chứng
  minh chỉ có một pool.
  Dùng Node≥24 và locked dependencies; generate transition client offline bằng
  config Production build (không datasource URL), không dùng restore-only CLI
  với credential Production. Đóng gói generated client, manifests, catalog SQL,
  preserved-security SQL và hai proposals theo relative paths hiện có.
- [ ] Review source commit, bốn artifact hashes trong `production-plan.json`,
  SQL access/recovery và 44 net-new policy expressions/156 column actions.
- [ ] Phê duyệt riêng việc chạy `database/checks/pc02-2-statistics-readonly.sql`.
  Thực thi bởi công cụ pin TLS/hostname/user/ref, trong READ ONLY và ROLLBACK.
  Điều tra hai novel thiếu statistics, chronology và chapter/daily view history.
  Nếu missing row đã có chapter/daily views, **dừng view enablement**: workflow
  hiện tại INSERT lifetime=1 khi absent không thể suy ra số lifetime lịch sử.
  Không backfill/recalc/cập nhật workflow để lách gate; cần quyết định riêng.
- [ ] Bảo toàn 642 reading_status NULL và lifetime/daily history. Daily không phải
  unique readers, không có invariant sum(daily)=lifetime; không tự sửa 51/60 rows.
- [ ] Review Supavisor client/server connection budget, pg_stat_activity, limit của
  Foundation, PostgREST và toàn project. Render candidate pool1/instance, role limit2
  tính cả hai instance overlap, **chưa phải số đo Production**. Một process/instance,
  một service, auto-deploy Off và không chồng thêm deployment/probe pools.
  Nếu budget không đủ: dừng, review cấu hình mới;
  không tăng limits/deadlines tự động. Giữ acquisition12s/admission6s/execution5s.
  Dashboard supplement đã xác nhận Nano/pool15/user/database/max clients200;
  RO5 max60, reserved3+0 cho ordinary ceiling57. Allocation2 nằm trong từng limit nhưng
  capacity vẫn PENDING: cần server-wide usage/peak, shared Supavisor client
  usage/peak, các concurrent budgets khác và margin do owner chấp thuận. Xem
  [capacity assessment](pc02-3a-blocker-resolution.md#98-dashboard-capacity-supplement--chưa-đủ-điều-kiện-pass).
  Dashboard bổ sung: current7/60 và Live9/60, visual peak24h<15 chưa exact;
  commitment1.2GB/SEVERE cần resource evidence riêng dù connections thấp.
  Metrics M1/M2 đã thực hiện ở final preparation, không lặp lại collection;
  memory commitment vượt limit và shared-client metrics unavailable vẫn phải review.
  Không yêu cầu nâng gói hoặc cài
  monitoring stack chỉ để đóng local candidate. Capacity/memory gates chỉ chặn
  activation, không chặn commit source candidate đang disabled/PENDING.
- [ ] Chốt window, người apply/recovery và cách kiểm soát concurrent writes của
  website cũ. Không tự pause Vercel. CREATE POLICY có thể cần khóa ngắn: bounded
  lock_timeout5s; nếu không có window an toàn hoặc lock timeout thì ROLLBACK.

## Gate 1 — Fresh backup, restore và baseline độc lập

1. Pin project `sctbtzvlzrhrhqveceln`, host
   `aws-0-ap-southeast-2.pooler.supabase.com:5432`, database `postgres`, PG17.12,
   migration user `postgres.sctbtzvlzrhrhqveceln`. Verify CA bytes/expiry và
   hostname/TLS socket; không dựa vào nullable project GUC hoặc pg_stat_ssl
   của hop Pooler→PostgreSQL để phủ nhận TLS client→Pooler.
2. Tạo fresh consistent custom-format backup trong `C:/Novely_Backups/` hoặc
   secret store ngoài Git có ACL hạn chế. Không log connection URL/password.
   Dùng cùng snapshot cho backup/data fingerprints nếu cần đối chiếu exact.
3. Kiểm tra `pg_restore --list`, restore sang DB Local dùng một lần có guard
   target, kiểm tables/FK/indexes/triggers/content sync, row counts/fingerprints
   và sequence state. Không restore lên source hoặc Supabase. Không dùng dump
   27/11 thay backup mới. Ưu tiên PG17 để so canonical definitions; PG18 có NOT NULL
   catalog khác và Local legacy dump CRLF. PC02.3A còn chứng minh PG18 reparsing
   bốn CHECK chuyển cast varchar[]→text[] sang cast từng phần tử, cùng truth values.
   Không bỏ constraints/casts hoặc normalize catalog tùy ý để bỏ qua mismatch.
   Tái sử dụng cách backup/restore đã review trong
   [Supabase runbook](supabase-deployment-runbook.md); không chạy lại migration/
   DDL BE02.4, `database/schema.sql`19 bảng hoặc reference snapshot lên Production.
   SQL dump không backup binary Storage objects; chúng không bị thay trong delta.
4. Fresh READ ONLY preflight: 21 tables, 70 indexes, 14 table triggers, 103 validated
   constraints, 8 public invoker functions, 1 policy Foundation, 10 sequences;
   invalid/unvalidated=0. Kiểm exact names/definitions/ACL/default ACL/RLS flags,
   event bindings và sáu platform event-trigger function fingerprints.
5. Thu preserved-security receipt bằng
   `backend/scripts/sql/production-preserved-security.sql`, cùng source-reviewed
   catalog SQL. Receipt ngoài Git; không ghi role password hoặc user row payload.
   Không đọc/xuất secret GUC values; snapshot chỉ pin reviewed SQL-security values
   và tên GUC khác, không thay quy trình quản trị secret/platform configuration.
   So độc lập với approved source/backup: không lấy hash từ live rồi mặc nhiên
   tin nó. Reviewer phải giải thích mọi khác biệt, đặc biệt `genres.description`,
   tám legacy functions, existing grants/policies và platform objects.
6. Review metadata canonical của baseline/candidate, điền sáu event descriptors,
   preserved security digest, receipt hash/reviewer/SHA và measured budget vào
   manifest. Giữ nullable TEXT description, không thêm SELECT description cho
   new runtime chỉ để phục vụ chatbot. Chatbot vẫn dùng server adapter hiện có.
   Review riêng platformTrust attestation: project, source SHA, evidence receipt
   SHA và identity digest bind attributes/grantor/edges của CLI và administrative
   roots. Current live catalog chỉ STRUCTURAL_MATCH_PENDING_INDEPENDENT_REVIEW;
   operator/lifecycle provenance và baseline cần reviewer độc lập xác nhận.
   Khi có canonical function evidence, giữ raw SHA bên cạnh canonical SHA: chỉ
   sáu legacy bodies được thay CRLF separators thành LF và vẫn phải khớp reviewed
   hash; không trim/format SQL, không đổi literal, header hoặc definer properties.
   Placeholder SQL `__REVIEWED_PRESERVED_SECURITY_SHA256__` phải được thay bằng
   baseline **đã review**, và raw SQL/artifact hashes phải được review lại.
7. Chỉ đánh dấu review/budget approved khi evidence thật đầy đủ; không đổi status
   string để vượt guard. Old Foundation/Local/Staging verifiers giữ nguyên.

## Gate 2 — Controlled apply, chưa bật traffic

1. Website hiện tại và `novely_backend` giữ nguyên. Chỉ dừng/drain tiến trình
   candidate dùng `novely_runtime_prod` nếu có; không kill toàn Node/Next hoặc
   stop website của nhóm. Đóng audit/runtime connections không còn cần thiết.
   Giữ ingress candidate private/đóng hoặc health-only trong verification window.
   Chưa switch BFF không có nghĩa chưa có traffic: guest view POST dùng Origin,
   không JWT; server caller có thể tự đặt Origin. Không public API/mở writes trước
   statistics gate và approval traffic. CORS không thay firewall/access boundary;
   hosting phải có phương án này trước triển khai, không thêm auth nghiệp vụ mới.
2. Executor đã review mở BEGIN, ON_ERROR_STOP, lock/statement timeouts; đối chiếu
   hashes và fresh baseline ngay trong window. Set project interlock và verified
   baseline receipt sau khi target/TLS/preflight độc lập PASS. Marker không thay
   identity proof. Không dùng lại executor Staging bị pin ref khác một cách mù.
3. Apply `database/proposals/pc02-production-access.sql` trong transaction.
   Role mới NOLOGIN, không password trong SQL; không COMMIT trong file proposal.
   Không ALTER business tables/triggers, DROP existing policies, default ACL,
   platform ownership hoặc grants của Next/`novely_backend`.
4. Trước COMMIT audit exact candidate: 21 tables, **45 policies** (44 new + 1
   Foundation), **15 public functions** (7 new + 8 legacy), 156 column actions,
   13 DELETE grants, zero sequence/CREATE/REFERENCES/TRUNCATE/MAINTAIN rights.
   No database CREATE hoặc GRANT OPTION. Cấm mọi outgoing runtime membership;
   chỉ một incoming management edge postgres→novely_runtime_prod, grantor
   supabase_admin, ADMIN=true/INHERIT=false/SET=false. Không revoke edge platform.
   No direct INSERT novels, UPDATE users.role hoặc direct interaction counters.
   Seven definers owner postgres; exact bodies/arguments/settings/direct and
   effective EXECUTE, no anon/authenticated/service_role/authenticator access.
   Social workflow body/ACL verifier giữ nguyên. Production dùng trust predicate
   riêng với independently reviewed identity attestation và full capability
   matrix; kiểm PUBLIC/inherited/SET/ADMIN và combined paths của mọi untrusted
   role. Local/Staging schema-trust guard giữ nguyên; không whitelist theo tên.
   Verify own-only Library policies have no broad union.
5. Verify all preserved-security metadata still matches baseline, including
   `novely_backend` settings/grants, old function ACL/default ACL, Foundation
   policy, schema/database grants and platform events. No `rls_auto_enable` copy.
   Preserved recipe chỉ projection đúng net-new management edge nói trên, sau
   khi audit exact edge độc lập; các memberships khác vẫn phải giữ nguyên.
   Any mismatch: ROLLBACK and confirm baseline, never auto-repair.
6. Credential provisioning is a separate approved step in the same controlled
   process: random runtime password in memory, external env with restricted ACL;
   LOGIN only after candidate audit. No admin secret in either application.
   An independent runtime LOGIN cannot observe an uncommitted role: do not call
   a SET ROLE check inside this transaction a LOGIN acceptance.
7. Executor COMMIT only after transaction gates PASS. On uncertain COMMIT outcome:
   stop new traffic, reconcile through independent read-only audit; never replay
   SQL/mutations or compensate counters blindly.

## Gate 3 — Runtime LOGIN, Storage và BFF/deployment

- [ ] Fresh independent LOGIN + full Production admission on each physical
  connection, singleton prewarm/repair/readiness. No postgres HTTP runtime.
  Cold/idle/replacement/concurrent read-only probes within pool1 and time budgets.
  No simultaneous harness/runtime pools outside the reviewed aggregate budget2. Stop on admission drift.
- [ ] Runtime env copies `backend/.env.production.example` outside Git. Same
  existing AUTH_SECRET as Production Next; compare safely in a trusted process,
  emit boolean only, not secret/hash. No automatic secret rotation/new JWT to
  rerun old Staging suites. HS256, novely_session, 1/30-day TTL remain compatible;
  DB is authoritative for roles. Verify Secure/HttpOnly/Lax/Path=/, no Domain.
- [ ] Existing Storage avatars/covers both public-read, 2MiB and PNG/JPEG/WebP.
  Server-only project-pinned keys, application covers ≤768000 bytes. Confirm
  anonymous write denial with separately approved HTTP probe; SQL ACL alone
  is not that proof. Do not alter buckets/policies or delete existing objects.
  Production synthetic uploads require explicit scope/marker/cleanup approval;
  mocked PC02.2 uploads are not live evidence. Old image deletion stays disabled.
- [ ] Hosting provides HTTPS certificate, stable exact origin, secret storage,
  process shutdown/drain and safe logs. CORS exactly `https://novely-two.vercel.app`.
  Set `NOVELY_INTEGRATION_PROFILE=production`, backend URL and exact server-only
  `NOVELY_BACKEND_ALLOWED_ORIGINS` **after origin approval**, no wildcard/path,
  HTTP, userinfo or localhost fallback. Preserve root chatbot/provider variables.
- [ ] health/ready200, authenticated read compatibility and public reads without
  session forwarding. No retry on follow, view, toggle, unknown commit or other
  mutations. Select focused live probes separately; reuse BE03–BE06 evidence,
  no automatic full Production acceptance/data seeding.
- [ ] Only after Backend gates PASS: separately approve frontend deployment and
  merge/main changes. Main deploys automatically; no merge as part of DB apply.
  Keep current deployment/commit/env receipt for rollback, preserve chatbot/UI.
  Build lại từ source sạch với env đã duyệt; không deploy `.next`/offline font mocks
  hoặc synthetic process configuration dùng cho PC02.2 compilation evidence.

## Recovery and receipts

- Before COMMIT: ROLLBACK, verify fresh baseline and no new objects.
- After COMMIT failure: stop ONLY new traffic/runtime, reconcile transaction
  outcome, preserve evidence, clean only explicitly approved synthetic fixtures
  by ID/ownership/marker, and review candidate exact net-new inventory.
- Run `pc02-production-recovery.sql` inside a guarded transaction with reviewed
  recovery marker. It disables/removes only the new role, 44 policies, seven
  functions and exact grants/settings. No DROP OWNED, CASCADE, global REVOKE,
  resetting sequences or deleting/recalculating business data. Do not broaden
  recovery if dependencies drift or an unrelated role gained a dependency.
  Recovery guard cũng yêu cầu đúng management edge ADMIN-only; nếu thêm SET,
  INHERIT, incoming hoặc outgoing edge khác thì dừng trước bất kỳ NOLOGIN/DROP.
- Check baseline/security metadata after inverse before COMMIT recovery. Keep old
  website active; if frontend was separately deployed, use its approved previous
  deployment/env rollback. Removing new role cannot revert legitimate user writes.
  Never restore a whole database to hide ACL/data drift.
- Exact before/after data fingerprints are meaningful only over a coordinated
  snapshot/write window. With the existing website writing legitimately, changes
  must be investigated and attributed, not forcibly reset to a stale receipt.
- Save UTC timestamp, executed source SHA and dirty-file hashes, project/TLS role,
  backup/restore receipt, catalog/security digests, 21 data digests, test/cleanup
  and recovery outcomes outside Git. Reports keep aggregate counts/references.
  Credentials, dumps, object keys and raw data stay outside repository/log output.

## Danh mục approval READ ONLY chính xác — chưa thực hiện

Các nhóm dưới độc lập với approval DDL/LOGIN/deployment. Chỉ target Production
đã pin ở Gate1; không audit Staging. Output restricted receipts ngoài Git, không
in row payload/data digests vào Terminal/chat. Mỗi transaction phải READ ONLY,
UTC, bounded statement timeout, ROLLBACK; không giữ transaction chờ chat.

| ID | Truy vấn/tool đã có | Evidence cần thu và stop gate |
| --- | --- | --- |
| RO1 | `production-audit.pg17.mjs --production-admin-only` | Source đã review: TLS socket/CA+hostname, identity/version, exact table set, catalog/schema hashes, ACL/default ACL/memberships, RLS/policies, functions/event triggers, integrity, sequence state, 21 aggregate counts/digests và Storage catalog. Admin-only dùng60s như PC02.1; không chạy default mode vì có nhánh Staging. Thiếu evidence/drift thì dừng; raw receipt ngoài Git |
| RO2 | `database/checks/pc02-2-statistics-readonly.sql` | 3 SELECTs: chỉ các novel thiếu statistics (ID/time/status/chapter views/retained daily rows+views), lifetime-vs-daily rollup và date coverage.15s. Không author/email/content. Quyết định missing statistics trước write enablement; không sửa dữ liệu |
| RO3 | `backend/scripts/sql/production-preserved-security.sql` | Full preserved metadata/fingerprint với grantor; sanitized GUCs, không role password. So source/backup độc lập; không lấy live digest làm trusted baseline tự động |
| RO4 | SQL schema-trust dưới đây | Toàn bộ effective CREATE và INHERIT/SET ROLE/ADMIN OPTION paths. Bất kỳ untrusted path/PUBLIC CREATE thì dừng, không revoke hoặc whitelist platform. Trước apply role mới chưa tồn tại là expected; sau apply phải tồn tại và không có unsafe capability |
| RO5 | SQL capacity dưới đây | Snapshot role/client usage, server limits. Không query text, IP, JWT hoặc session payload. Đây chưa phải bằng chứng Supavisor/client quota hoặc hosting process topology; cần platform config/budget được review riêng |

RO1 đã đọc catalog/schema/data trong cùng REPEATABLE READ snapshot; RO2–RO5 là
transactions độc lập, phải ghi timestamp riêng, không ghép thành cùng snapshot.
Nếu drift do website đang ghi, phân tích và chọn coordinated window; không reset
data để khớp snapshot cũ. RO3 cần cùng UTC/search_path như runtime để canonical
signatures ổn định.

SQL RO4/RO5 được đề nghị chạy bằng audit connection riêng, sau external TLS/
target attestation. Block dưới không chứng minh hostname/project bằng GUC:

RO4 SQL dưới là raw observation predicate cũ, có thể ghi CLI administrative
SET paths như receipt ban đầu. Không relabel kết quả đó thành trust PASS. Final
Production classification thu `PRODUCTION_TRUST_SQL` (roles, grantors, full
capability matrix, settings names và ownership), dùng
`inspectProductionPlatformEvidence` cho baseline; runtime admission bắt buộc
`assertProductionPlatformTrust` với approved independent attestation. Không dùng
baseline phase để bỏ yêu cầu runtime role/management edge sau apply.

```sql
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL timezone='UTC';
SET LOCAL search_path=pg_catalog,public,pg_temp;
SET LOCAL statement_timeout='15s';
SELECT current_database() AS database,current_user AS role,
 current_setting('server_version_num') AS version,
 current_setting('supabase.project_ref',true) AS reported_project_ref,
 current_setting('transaction_read_only') AS read_only;
-- Stop unless postgres/postgres/170012/on, optional ref NULL/empty or pinned ref.

-- RO4a: PUBLIC CREATE and pending-role inventory.
SELECT EXISTS(SELECT FROM pg_namespace n,
 LATERAL aclexplode(COALESCE(n.nspacl,acldefault('n',n.nspowner))) a
 WHERE n.nspname='public' AND a.grantee=0 AND a.privilege_type='CREATE') AS public_create,
 to_regrole('novely_runtime_prod') IS NOT NULL AS runtime_exists;

-- RO4b: exact reviewed trust predicate, with capability paths for findings.
WITH untrusted AS (
 SELECT r.oid,r.rolname FROM pg_roles r WHERE
 r.rolname=ANY(ARRAY['novely_runtime_prod','novely_backend','anon','authenticated','service_role','authenticator'])
 OR (NOT r.rolsuper AND NOT r.rolname=ANY(ARRAY['postgres','supabase_admin','pg_database_owner']))
)
SELECT u.rolname AS untrusted_role,t.rolname AS create_capability_role,
 u.oid=t.oid AS direct_create,pg_has_role(u.oid,t.oid,'USAGE') AS inherited,
 pg_has_role(u.oid,t.oid,'SET') AS can_set_role,
 pg_has_role(u.oid,t.oid,'MEMBER WITH ADMIN OPTION') AS admin_option
FROM untrusted u CROSS JOIN pg_roles t
WHERE has_schema_privilege(t.oid,'public','CREATE') AND
 (u.oid=t.oid OR pg_has_role(u.oid,t.oid,'USAGE') OR pg_has_role(u.oid,t.oid,'SET')
 OR pg_has_role(u.oid,t.oid,'MEMBER WITH ADMIN OPTION'))
ORDER BY u.rolname,t.rolname;
-- Expected zero rows. Reviewed platform/owner capabilities are inventoried separately:
SELECT rolname,rolsuper,rolcreatedb,rolcreaterole,rolbypassrls,
 has_schema_privilege(oid,'public','CREATE') AS public_create
FROM pg_roles WHERE has_schema_privilege(oid,'public','CREATE') ORDER BY rolname;

-- RO5: capacity snapshot only, not proof of Supavisor quota.
SELECT current_setting('max_connections') AS max_connections,
 current_setting('superuser_reserved_connections') AS superuser_reserved,
 current_setting('reserved_connections',true) AS reserved_connections;
SELECT r.rolname,r.rolconnlimit,count(a.pid) AS client_connections
FROM pg_roles r LEFT JOIN pg_stat_activity a ON a.usename=r.rolname
 AND a.datname=current_database() AND a.backend_type='client backend'
GROUP BY r.rolname,r.rolconnlimit ORDER BY r.rolname;
SELECT backend_type,state,count(*) AS connections FROM pg_stat_activity
 WHERE datname=current_database() GROUP BY backend_type,state ORDER BY backend_type,state;
ROLLBACK;
```

Approval kế tiếp cần tách rõ: (A) RO1–RO5; (B) fresh backup + restore Local và
receipt/snapshot coordination; (C) reviewed SQL apply/credential provisioning/
LOGIN acceptance/recovery/deployment. Phê duyệt A không bao gồm B/C hoặc Storage
HTTP writes. Giữ website hiện tại; chưa có hosting không được đánh dấu deploy-ready.

# PC02.3A — Preflight Blocker Resolution Candidate

Ngày 02/12/2026. **Final local candidate và targeted READ ONLY evidence PASS;
Production activation BLOCKED.** Hướng thiết kế D09–D12 và probes bổ sung đã được
người dùng phê duyệt; chưa có approval activation hoặc independent trusted baseline.

**Kết quả mới nhất ở [mục 9](#9-final-resolution--d09d12).** Mục 1–8 giữ evidence
của checkpoint offline trước đó (09:57 UTC), gồm trạng thái và đề xuất tại thời
điểm ấy; các mục pending cũ được cập nhật bởi bảng closeout ở mục 9. Hai bản báo
cáo trước sửa đã được giữ ngoài Git cùng receipts mới, không mất evidence lịch sử.

## 1. Evidence và provenance

- Base/source HEAD `5bf47d3058c46d9168d6394b26c602e2df3a64bb`, branch
  `integration/backend-be01-be06`. Runner/test sửa trong working tree, chưa commit;
  không gán HEAD này làm SHA chứa bản sửa. Báo cáo preflight trước giữ nguyên.
- Input: `C:/Novely_Backups/pc02-3a-20261202T074320183Z/`, đủ chín JSON receipts.
  Tám hashes đã công bố trong báo cáo gốc được kiểm lại; cả chín files giữ nguyên
  bytes trước/sau analysis. `analysis.json` được hash để nhận diện đầu vào, không
  tuyên bố có historical hash độc lập nếu báo cáo trước không công bố nó.
- Live evidence cũ: 07:44:43.336–07:45:43.268 UTC ngày 02/12/2026; từng RO là
  transaction riêng. Không ghép thành một snapshot hoặc đổi nhãn raw receipt.
- Derived receipt:
  `C:/Novely_Backups/pc02-3a-resolution-20261202T095724991Z/offline-resolution.json`.
  Analysis timestamp ghi trong receipt; directory tắt inheritance, chỉ Windows
  ADMIN hiện tại và SYSTEM; file kế thừa đúng hai ACL từ directory hạn chế.
  Receipt SHA-256: `f4edf0ff2ce53eb02e8258b854bf30543d7b8164a5f37b14a731c87c27953382`.
  Đây là **file hash**, không phải Production data fingerprint.
- Receipt mới giữ hashes input/source, trạng thái Git thực tế, definitions dùng
  đối chiếu, kết quả replay và giới hạn. Không sao chép per-table data hashes,
  novel IDs, object keys hoặc credential vào tài liệu/test Git.
- Chỉ đọc thêm schema-only files đã có `restore-schema.sql` và
  `restore-schema-clean.sql`, cùng ignored catalog Staging lịch sử. Không đọc
  admin secret, không tạo backup, không restore, không mở kết nối database/API.
  Chỉ truy cập web tài liệu chính thức để xác minh hành vi platform.

## 2. Findings và trạng thái

| Finding | Trạng thái | Kết luận |
| --- | --- | --- |
| RO1 bigint/name[] typing | RESOLVED_LOCAL | Predicate nhận đúng wire types, replay completeness PASS; raw overall giữ PARTIAL_NOT_PASS |
| Sáu legacy function mismatches | RESOLVED_LOCAL | Chứng minh chính xác khác CRLF/LF trong body bằng backup bytes và hai phía hash; chưa đổi baseline |
| Phê duyệt Production-specific raw function baseline | PENDING_APPROVAL | Cần review proof độc lập; không dùng normalization trong runtime |
| Constraint aggregate hash mismatch | NEEDS_LIVE_EVIDENCE | Thiếu canonical Production definitions; chưa xác định object khác và nguyên nhân |
| cli_login_postgres trust | PENDING_APPROVAL | Evidence phù hợp platform CLI admin identity; current trust predicate vẫn FAIL |
| Automatic admin membership khi CREATE ROLE | BLOCKED | Access SQL, identity verifier và preserved-security comparison hiện không tương thích edge PG17 này |
| Hai zero-view missing statistics | RESOLVED_LOCAL | Workflow cho phép lazy initialization; giữ dữ liệu, bắt buộc fresh revalidation trước write enablement |
| Pool5 / Supavisor budget | NEEDS_LIVE_EVIDENCE | RO5 chỉ là snapshot; thiếu Dashboard quotas/peak/topology |
| Activation/deployment | BLOCKED | Trust, constraints, candidate review, capacity, hosting và backup/verified restore chưa đủ gates |

## 3. RO1 — nguyên nhân và sửa local

`production-audit.pg17.mjs` trước đây yêu cầu number cho Storage limit và JS array
cho effective role list. Phiên bản đang cài `pg@8.23.1`/pg-types trả:

| SQL/result | PostgreSQL wire type | Kiểu JS thực tế | Xử lý |
| --- | --- | --- | --- |
| storage.buckets.file_size_limit | bigint / OID20 | string `"2097152"` | Validate decimal không âm, trong int8; canonical text, không làm tròn Number |
| ARRAY(SELECT pg_roles.rolname ...) | name[] / OID1003 | string dạng `{anon,...}` | Parse nghiêm ngặt array một chiều, quoted names/escapes; reject NULL/malformed/duplicate/non-string |
| ARRAY(SELECT rolname::text ...) mới | text[] / OID1009 | JS string[] | Validate cùng role-name contract; không đổi global pg parser |

Chỉ sửa query array cast trong audit collector; không sửa admission SQL/verifier.
Storage validator vẫn nhận nullable limit như schema để mô tả evidence; một limit
NULL hay lớn không phải approval Storage policy. Number chỉ được nhận nếu là safe
integer; string giữ chính xác tới int8 max, không nhận scientific notation,
whitespace, dấu cộng, số âm, overflow hoặc object coercion.

`canonicalAuditRoleNames` không chấp nhận scalar, nested/dimension array, phần tử
thiếu, NULL, tên rỗng/NUL/quá 63 UTF-8 bytes. Raw metadataFingerprint và social
evidence hashes vẫn kiểm trên **raw object trước/sau không thay đổi**; không reseal
receipt sau normalize, không chấp nhận sửa role list bằng typing compatibility.

**Offline replay:** productionAdminComplete=true trên RO1 receipt gốc; so sánh
serialized input trước/sau bằng nhau. Raw overall vẫn `PARTIAL_NOT_PASS`, không
đổi receipt gốc thành COMPLETE. Đây không phải fresh Production audit, runtime
admission, schema trust PASS hoặc activation eligibility.

## 4. Trust — CLI admin và membership tự động

RO3/RO4 ghi `cli_login_postgres`: LOGIN, NOINHERIT, không SUPERUSER, CREATEROLE,
CREATEDB, REPLICATION hoặc BYPASSRLS; connlimit=-1. Password valid-until
22/11/2026 11:06:39.347849 UTC, trước snapshot. Một outgoing membership duy nhất:

| Member | Granted role | Grantor | ADMIN | INHERIT | SET |
| --- | --- | --- | --- | --- | --- |
| cli_login_postgres | postgres | supabase_admin | false | false | true |
| postgres | novely_backend | supabase_admin | true | false | false |

Không có incoming membership tới CLI role. Application roles anon,
authenticated, service_role, novely_backend không có outgoing memberships;
authenticator chỉ SET tới anon/authenticated/service_role, không ADMIN/INHERIT.
Vì không có membership edge đi vào CLI role, snapshot không có chuỗi membership
SET/INHERIT/ADMIN từ ứng dụng tới nó. Superuser supabase_admin vẫn có quyền
quản trị vốn có; CREATEROLE của một platform role khác tự nó chưa chứng minh
role đó có ADMIN trên CLI role. Không đồng nhất các khả năng này với runtime.

CLI role có SET tới postgres và qua postgres là database owner, nên RO4 ghi hai
CREATE-capable targets postgres/pg_database_owner. NOINHERIT không ngăn SET ROLE.
Expiry là hạn password, không tước memberships, không hủy session đang mở và
không chứng minh mọi cách authentication đã vô hiệu. Tên/expiry/grantor riêng lẻ
không đủ chứng minh identity tin cậy.

Supabase xác nhận CLI tạo administrative identity này khi không truyền DB
password; role được platform quản lý và có thể tái tạo. Evidence phù hợp cơ chế
đó, nhưng chưa chứng minh ai đã chạy CLI trên project này.
[Supabase: CLI login role](https://supabase.com/kb/troubleshooting/permission-denied-when-deleting-the-cli_login_postgres-role-808bae).

**Đề xuất, chưa áp dụng:** owner xác nhận provenance/lifecycle CLI trên đúng
project. Nếu duyệt giữ role platform, review Production-specific trust attestation
riêng: exact identity/attributes, exact grantor và edge tới postgres, không thêm
incoming membership/application reachability, không PUBLIC/runtime CREATE hay
capability mới. Kiểm lại toàn bộ graph mỗi admission; drift fail closed, không
whitelist `cli_*`, không trust qua tên/expiry, không đổi Local/Staging guard.
Negative cases phải gồm giả tên nhưng grantor/attributes khác, extra edge, app
SET/INHERIT/ADMIN path và PUBLIC CREATE. Chưa triển khai exception khi chưa duyệt.
Nếu không chấp nhận admin identity trong threat model, platform owner có thể
review quản lý lifecycle bằng Management API; việc đó cần approval riêng, không
chạy DELETE/NOLOGIN/REVOKE trong task này.

**Blocker độc lập:** trên PG16+, postgres tạo role mới sẽ nhận management
membership ADMIN=true, INHERIT=false, SET=false, grantor supabase_admin. RO3 đã
có đúng edge ở novely_backend. Supabase nêu postgres không thể revoke membership
này; ADMIN cho phép quản lý/drop/grant role, không mặc nhiên kế thừa hoặc SET.
[Supabase: membership granted by supabase_admin](https://supabase.com/kb/troubleshooting/cant-revoke-a-role-membership-granted-by-supabase_admin-d08922).

Candidate hiện tại sẽ chặn edge tương tự khi tạo novely_runtime_prod tại:

- `database/proposals/pc02-production-access.sql`: postcondition cấm mọi edge
  có member hoặc roleid là new runtime, nên dừng trước COMMIT.
- `backend/src/database/verify-production.js`: identity membership boolean cấm
  cả incoming/outgoing edge.
- `backend/scripts/sql/production-preserved-security.sql`: roles loại new runtime
  nhưng memberships vẫn thu toàn graph; automatic edge mới làm preserved digest
  đổi dù old roles/grants không đổi.

Đề xuất review đồng bộ ba chỗ trong **task candidate riêng**: chỉ một exact
management edge `postgres -> novely_runtime_prod`, grantor supabase_admin,
ADMIN=true/INHERIT=false/SET=false. Cấm mọi outgoing runtime edge và mọi incoming
edge khác; audit edge này riêng trước khi projection khỏi preserved comparison.
ADMIN của owner có thể cấp membership sau này nên phải kiểm lại graph, không gọi
đây là quyền vô hại. Recovery giữ khả năng DROP role bởi owner, kiểm graph sau
inverse. Không broad-ignore memberships hoặc revoke platform edge để ép PASS.
Chưa thay source runtime, SQL hashes, preserved recipe hay baseline trong lượt này.

## 5. Canonical function và constraint comparison

Hai schema-only files đã có header PG17.12, dumped by pg_dump18.3. Trích body của
sáu functions và dựng đúng pg_get_functiondef envelope (signature/return type,
LANGUAGE plpgsql, dollar body). Với **cả hai files**, raw definition SHA-256 khớp
RO1 Production cho 6/6 objects. Chỉ đổi CRLF thành LF trong body thì hash khớp
reviewed candidate cho 6/6. Giữ raw hashes/definitions và hai phía comparison
trong restricted derived receipt. Không có multiline single-quoted literals
trong sáu bodies; không thay token, identifiers, operators, statements hoặc
search_path/SECURITY properties.

| Object | CRLF separators trong body | Nguyên nhân đã chứng minh |
| --- | --- | --- |
| recalc_counters() | 14 | CRLF Production/backup, LF candidate |
| set_updated_at() | 5 | CRLF Production/backup, LF candidate |
| trg_chapter_likes_count() | 10 | CRLF Production/backup, LF candidate |
| trg_comments_count() | 10 | CRLF Production/backup, LF candidate |
| trg_follows_count() | 12 | CRLF Production/backup, LF candidate |
| trg_novel_likes_count() | 10 | CRLF Production/backup, LF candidate |

Cả tám legacy functions vẫn owner postgres, SECURITY INVOKER tại snapshot; hai
content-sync definitions khớp candidate ngay bằng raw hashes, phù hợp source
`database/migrations/20261125_01_expand_legacy.sql`. Migration giữ sáu functions
cũ; `database/schema.sql` là blueprint khác, không dùng để thay definitions.
Không có bằng chứng sáu lệch hashes do PG17/18 hoặc search_path: phép đối chiếu
exact ở trên đã đủ giải thích sáu khác biệt cụ thể.

Đây là diagnostic proof, không đề xuất normalize arbitrary function bodies trong
admission. Hướng xử lý tối thiểu: reviewer độc lập review backup-derived raw
definitions, sau approval mới chuẩn bị **Production-only exact raw baseline**;
không sửa functions trên DB hoặc lấy live hashes điền tự động vào manifest.
Không chứng nhận backup là fresh hoặc complete restore chỉ bằng file timestamps;
lineage extraction lịch sử còn hạn chế. Fresh backup/verified restore vẫn riêng.

**Constraints còn thiếu evidence:** RO1/RO3 chỉ giữ aggregate hash/count-by-type,
không giữ 103 canonical entries hoặc raw constraint definitions của Production.
Archived Staging catalog hash khớp candidate, có 37 CHECK/34 FK/21 PK/11 UNIQUE.
Backup schema cũ cộng source EXPAND mô tả lịch sử, không chứng nhận full canonical
catalog hiện tại. Không thể xác định constraint nào khác chỉ từ digest.

Đã thử đối chiếu diagnostic FK qualification `REFERENCES public.<table>` từ
archived catalog; aggregate vẫn không khớp. Không quy mismatch cho search_path.
PG18 thêm 114 NOT NULL constraints là finding Local PC02.2 riêng; Production
receipt PG17 có 103 nên không dùng việc bỏ type=n để giải thích mismatch này.
Không loại constraints, đổi ordering, bỏ casts/actions/validation/deferrability
hoặc thay hash để vượt gate. Trạng thái của từng Production constraint chưa
đối chiếu: **NEEDS_LIVE_EVIDENCE**, không tuyên bố 103/103 semantic PASS.

### Metadata READ ONLY cần duyệt bổ sung, chưa chạy

Pin cùng Production project/host/role/TLS như runbook; transaction READ ONLY,
statement_timeout15s, ROLLBACK và restricted receipt. Không thu user rows.
Thu context `server_version_num`, `search_path`, `current_schemas(true)`,
`DateStyle`, database datcollate/datctype. Sau đó query đúng canonical recipe:

```sql
SELECT jsonb_agg(jsonb_build_object(
  'table',c.relname,'name',x.conname,'type',x.contype,
  'definition',pg_catalog.pg_get_constraintdef(x.oid,true),
  'validated',x.convalidated,'deferrable',x.condeferrable,
  'deferred',x.condeferred,'deleteAction',x.confdeltype,
  'updateAction',x.confupdtype,'deleteSetColumns',x.confdelsetcols
) ORDER BY c.relname,x.conname) AS constraints
FROM pg_catalog.pg_constraint x
JOIN pg_catalog.pg_class c ON c.oid=x.conrelid
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public';
```

Lưu full entries và hash trên JS serialization theo catalog recipe. Nếu cần
phân biệt rendering, chạy lại cùng SELECT trong **cùng** transaction sau SET LOCAL
search_path=pg_catalog,public,pg_temp; so từng table/name/field với source và raw
receipt, không tự chấp nhận hash mới. Nếu definition khác, thu riêng conkey,
confkey và referenced relation của đúng object; dừng và review semantic delta.
Không cần lặp toàn RO1–RO5 hoặc acceptance suite để thu metadata thiếu này.

## 6. Statistics — giữ dữ liệu và lazy initialization

RO2 có hai novel thiếu statistics: mỗi novel một published chapter,
chapter_views=0, retained_daily_rows=0 và retained_daily_views=0. Một record trước
BE02.4, một sau reported audit; không suy ra người tạo hay lineage row lịch sử.

Source Writer create/promotion `be04-6-novel-write-access.sql` không tạo statistics.
`be06-social-access.sql` / `novely_be06_view(integer)` lấy advisory xact lock
(505,novelId), kiểm lại novel/chapter published sau lock, tăng chapter count,
INSERT statistics view=1 ON CONFLICT tăng lifetime và upsert UTC daily trong
cùng transaction. `backend/src/modules/social/social.repository.js` gọi workflow
này; service không tăng lại counters. Failure/overflow rollback cả workflow;
không retry mutation khi outcome chưa rõ.

Với hai zero-view records tại snapshot, first view lazy initialize=1 không làm
mất observed chapter/daily history; giữ nguyên dữ liệu phù hợp source hiện có.
Đây là giải thích workflow, không chứng minh không từng có lịch sử đã bị xóa.
Giữ D03, không backfill/recalc. Trước write enablement phải fresh-check missing
rows và zero chapter/daily views; nếu có positive history thì dừng, quyết định
riêng, không dùng INSERT1 để thay lifetime lịch sử.

Giữ 51/60 lifetime>daily, không đồng nhất lifetime với retained daily sum; date
coverage lấy `day::text` từ RO1 (24/10–22/11), tránh JS DATE timezone artifact.
Các demographic counters không được workflow view tự suy diễn/tăng.

## 7. Capacity — thiếu gì để duyệt pool5

RO5: max_connections60, reserved3+0; trong database postgres có 13 client backends
(1 active/12 idle, gồm auditor), hai background workers inventory riêng.
Authenticator4, postgres2, novely_backend0/LOGIN limit5; new runtime chưa tồn tại.
Không trừ 13 từ 60 rồi chứng nhận headroom: snapshot thiếu project-wide peak,
Supavisor limits và process/rolling overlap.

Session Pooler giữ server connection cho client session; quota client và pool
size là các giới hạn khác nhau. Pool5 cần đủ cả hai và headroom database cho ứng
dụng/platform đang chạy.
[Supabase pooling and limits](https://supabase.com/docs/guides/database/connecting-to-postgres/pooling-and-limits),
[Prisma session-mode limits](https://supabase.com/docs/guides/database/prisma/prisma-troubleshooting).

Người có Dashboard access chỉ cần **xem/ghi nhận**, không bấm Save hay đổi limits:

1. Chọn đúng project sctbtzvlzrhrhqveceln, Database Settings → Connection pooling:
   compute tier, Database Max Connections, pool size áp dụng Session mode và
   Max client connections. Ghi timestamp; che connection URL/password/API keys.
2. Database Connections/Reports: current và peak server/client usage trên khoảng
   thời gian đại diện, các pools/roles khác (website cũ, PostgREST, Auth, Storage,
   Realtime, CLI/audit); phân biệt database-server capacity với shared-pooler
   client quota. Ghi khoảng đo/headroom vận hành được owner chấp thuận.
3. Xác nhận hosting topology sau khi chọn: một Node process/một singleton pool5,
   không worker/replica/rolling overlap; audit/probe runtime phải đóng trước mở
   pool5. Role LOGIN5 là proposed ceiling, không thay bằng chứng quota. Giữ các
   budgets acquisition12s/admission6s/execution5s đã review.

Không cần Production load test hoặc tăng connection limits. Nếu budget không đủ,
review cấu hình khác riêng; `PENDING_HOSTING_SELECTION` giữ nguyên.

## 8. Kiểm thử, diff và quyết định cần duyệt cùng một lượt

| Targeted check | Kết quả |
| --- | --- |
| production-audit.test.js | **219/219 PASS**: thực tế OID20/1003/1009, raw seals, quoted names, invalid types/precision/overflow và missing evidence; unchanged CLI trust rejection |
| production-prep-tests/verifier.test.js | **25/25 PASS**: thêm proof incoming admin-only edge hiện vẫn bị identity gate chặn; guards khác giữ nguyên |
| RO1 receipt replay | PASS offline, raw serialized input không đổi; không fresh live PASS |
| Backup function comparisons | 6/6 mỗi file, hai schema-only files; không chạy SQL |
| Syntax audit runner và git diff --check | PASS |

Tổng **244/244 targeted tests PASS**. Không chạy Foundation/BE01–BE06 suites,
cloud tests hoặc runtime admission. Test mới về trust chứng minh guard cũ vẫn
reject, không chứng nhận exception chưa được implement. Sau approval candidate
trust/membership mới mới triển khai các positive/negative graph tests nêu trên.

Files trong lượt này:

- `backend/staging-prep-tests/production-audit.pg17.mjs`: audit-only type handling.
- `backend/staging-prep-tests/production-audit.test.js`: wire/evidence regressions.
- `backend/production-prep-tests/verifier.test.js`: automatic membership blocker.
- `docs/pc02-3a-blocker-resolution.md`: báo cáo này.

`docs/pc02-3a-production-preflight.md` đã untracked từ đầu, giữ nguyên làm evidence.
Scripts/logs offline ở ignored `backend/.local/pc02-3a-resolution/`; receipt phân
tích ngoài Git. Không stage files hoặc Microsoft/.

Danh sách quyết định gộp để review, **không phải approval đã có**:

1. Duyệt local typing fix và kết quả offline replay; giữ nhãn evidence lịch sử.
2. Owner xác nhận CLI administrative provenance; chọn review exact
   Production-only trust attestation hoặc platform lifecycle remediation riêng.
   Chưa whitelist hoặc sửa quyền platform theo bất kỳ lựa chọn nào.
3. Duyệt task local candidate sửa đồng bộ membership gate/access/preserved
   comparison cho đúng một automatic management edge; giữ runtime không có
   outgoing membership, không sửa Staging guard. Review recovery và tests trước
   bất kỳ apply cloud nào.
4. Duyệt READ ONLY metadata supplement constraints ở trên. Function raw CRLF
   baseline cần independent review dựa vào proof, rồi mới proposal manifest mới;
   không bật auto-learning hoặc normalize admission.
5. Chấp thuận giữ missing_statistics zero-view và lazy initialization có fresh
   gate; giữ lifetime/daily, NULL legacy, không repair/backfill.
6. Cung cấp Dashboard capacity evidence và sau đó chốt hosting/process budget.
   Fresh backup/verified restore, security baseline review và activation vẫn là
   các approval/checkpoints riêng. Không tự chuyển sang activation.

## 9. Final Resolution — D09–D12

### 9.1. Targeted live evidence và provenance

Chỉ một connection Production audit, READ ONLY REPEATABLE READ, statement_timeout
15s, lock_timeout5s, timezone UTC, target PG170012/postgres và project
`sctbtzvlzrhrhqveceln` qua Session Pooler đã pin. CA bytes/validity, hostname/SNI,
TLS encrypted/authorized được kiểm trước queries. Nullable project GUC không
được dùng làm identity proof. Transaction **10:14:15.694–10:14:23.033 UTC** ngày
02/12/2026 (17:14:15–17:14:23 Việt Nam), PASS sau ROLLBACK; client đóng trong finally.

- Directory `C:/Novely_Backups/pc02-3a-final-20261202T101415105Z/`, ACL chỉ ADMIN
  hiện tại/SYSTEM, tắt inheritance tại directory; files kế thừa đúng ACL hạn chế.
- `targeted-supplement.json`, SHA-256
  `859e5bd98c657429c8d65b911d1ef2ddb57a0d7c4634f84242708f3825641912`.
- `final-resolution.json`, SHA-256
  `83a65226dbbf6bca6db87282ae514424fcc64cd34e631e210a8a5853b922c081`.
- Các hashes trên là receipt-file hashes. Data digests và missing novel IDs không
  đưa vào Git. Raw constraints/functions/role metadata nằm trong restricted receipt.
- Base SHA vẫn `5bf47d3058c46d9168d6394b26c602e2df3a64bb`; wrapper và local candidate
  là ignored/modified/untracked, không thuộc commit đó. Receipts ghi actual source
  bytes/hash và execution window; không gán base SHA làm SHA đã chứa bản sửa.
- Giữ nguyên chín receipts ban đầu và derived receipt09:57, kiểm hashes lại.
  Directory mới giữ `historical-offline-resolution-report.md` và
  `historical-initial-preflight-report.md` trước khi cập nhật tài liệu.

Probe chỉ thu constraints, tám function definitions, roles/memberships/capabilities,
security settings đã lọc secret values, ownership và missing-statistics query
đầu tiên từ source RO2. Không lặp full RO1–RO5, không query data fingerprints21
bảng, không Storage HTTP hoặc audit Staging. Không thực thi DDL/DML/cấp quyền.

### 9.2. Constraint mismatch đã giải thích chính xác

Đủ **103/103** names và metadata: **99 entries khớp tuyệt đối**, bốn entries chỉ
khác `definition`; FK actions/column sets, validation, deferrability và ordering
đều khớp. Default search_path và pg_catalog,public,pg_temp cho cùng catalog hash;
DateStyle ISO, MDY. Không phải schema qualification hoặc đơn thuần thiếu type=n.
Constraint raw hash mới khớp RO1 cũ, không drift giữa hai snapshots.

| Constraint | Production và historical/source form | Candidate/Staging form |
| --- | --- | --- |
| chapters.ck_chapters_status | varchar array {draft,published}, cast cả array sang text[] | cast từng phần tử varchar→text |
| novels.ck_novels_status | varchar array {ongoing,completed}, cast cả array sang text[] | cast từng phần tử varchar→text |
| profiles.ck_profiles_gender | varchar array {male,female,other}, cast cả array sang text[] | cast từng phần tử varchar→text |
| users.ck_users_role | varchar array {reader,author,admin}, cast cả array sang text[] | cast từng phần tử varchar→text |

Hai schema-only backup và `database/schema.sql` có đúng whole-array source forms;
EXPAND migration không sửa bốn CHECK này. Đây là khác stored parse/rendering,
không chỉ thay khoảng trắng: **Local PG18 reparsing chính các whole-array
expressions tái hiện đúng bốn candidate per-element definitions**. Không suy ra
chỉ vì version khác; đã thực thi kiểm chứng bằng TEMP constraints Local rồi
ROLLBACK. Không thay business tables hoặc constraints thật.

Local pg_cast xác nhận varchar→text là implicit binary coercion. Bốn finite
domains giữ đúng values/order, cùng text equality/ANY và NULL behavior; **38
synthetic truth-value cases** (kể cả NULL, Unicode, case/space variants) cho
IS DISTINCT FROM mismatch=0. CHECK NULL vẫn có cùng semantics, không đổi validation.

Inventory `database/proposals/pc02-3a-candidate-review.json` derive candidate
constraint hash từ archived reviewed catalog cộng đúng bốn **source-defined**
forms, rồi mới đối chiếu live: khớp exact103 entries. Không lấy live hash điền
trusted plan. Inventory là **PENDING_INDEPENDENT_REVIEW/notForRuntime**. Runtime
không normalize constraints; constraint hash mới cần reviewer độc lập chấp nhận.

### 9.3. Function canonicalization Production-only

`production-canonical.js` đã được nối vào Production verifier. Hai sync functions
EXACT; sáu legacy functions dùng body-CRLF→LF, canonical hash vẫn phải khớp
reviewed LF hash. Fresh raw hashes **8/8 khớp RO1 cũ**. Giữ raw/canonical hashes,
mode và source/probe provenance trong final receipt và admission return evidence.

Chỉ sáu tên/signatures đã chứng minh, owner postgres, INVOKER, đúng return type,
đúng pg_get_functiondef header mới đủ điều kiện. Không trim, thay indentation,
header EOL, token/operator hoặc schema. Reject nested dollar/multiline string
literals để không coi dữ liệu literal là EOL. New workflows phải exact raw hash.
Descriptor owner/signature/definer/type vẫn deep-compare toàn bộ với reviewed plan.

Không thay trusted function hashes hoặc Local/Staging canonicalization. Shared
Social verifier chỉ tách workflow checks và schema checks để tái sử dụng: wrapper
cũ vẫn gọi đủ cả hai; Production dùng workflow checks cộng strict platform
predicate riêng, không có ENV flag để bỏ trust.

### 9.4. Platform trust và management edge

Fresh evidence: **32 roles, 26 membership edges, đủ 992 ordered capability pairs**.
CLI attributes/expiry/edge như checkpoint trước; grantor supabase_admin được
kiểm với superuser attribute, postgres là database owner. Không CLI-owned objects,
không CLI role settings. Không incoming membership tới CLI. Chỉ supabase_admin
có effective INHERIT/SET/ADMIN tới CLI; application roles không tiếp cận nó.

`production-platform-trust.js` thu cùng loại metadata trong một bounded query
mỗi physical Production connection. Predicate kiểm completeness/types/unique
pairs, PUBLIC CREATE, effective CREATE và cả mixed SET→ADMIN paths từ mọi role
ngoài reviewed administrative roots. Path closure là bảo thủ: chưa rõ capability
thì reject, không tự chấp nhận vì NOLOGIN/NOINHERIT/BYPASSRLS hay tên `cli_*`.

Chỉ exact CLI→postgres edge grantor supabase_admin, ADMIN=false/INHERIT=false/
SET=true; không incoming/extra edge, không elevated CLI attributes, không direct
CREATE/ownership/settings, expiry phải có timestamp hợp lệ. Expiry không được
dùng để coi role hết khả năng quản trị. Runtime bắt buộc **independent attestation**
bind project/source SHA/receipt SHA/identity digest của roots+CLI và edge; thiếu,
sai hash hoặc drift đều fail closed. Phù hợp cơ chế platform trong
[CLI role KB](https://supabase.com/kb/troubleshooting/permission-denied-when-deleting-the-cli_login_postgres-role-808bae)
và [membership KB](https://supabase.com/kb/troubleshooting/cant-revoke-a-role-membership-granted-by-supabase_admin-d08922).

Live evidence đạt **STRUCTURAL_MATCH_PENDING_INDEPENDENT_REVIEW**; không giả lập
APPROVED attestation trên receipts thật để gọi trust PASS. Catalog grantor không
chứng minh ai trong nhóm đã chạy CLI. Cần owner/lifecycle confirmation và reviewer
độc lập trước khi attestation được dùng trong trusted plan.

Local candidate đã sửa đồng bộ identity guard, access/recovery SQL và preserved
recipe cho đúng một incoming edge postgres→novely_runtime_prod, grantor
supabase_admin, ADMIN=true/INHERIT=false/SET=false. Cấm mọi outgoing và incoming
khác. Recovery kiểm edge **trước** NOLOGIN/DROP. Preserved recipe chỉ bỏ đúng
net-new edge này, các memberships khác vẫn fingerprint; edge được audit riêng.
Không sửa grants/policies/functions nghiệp vụ hoặc REVOKE platform capabilities.

Ba artifact hashes mới chỉ nằm trong **unapproved candidate inventory**; trusted
`production-plan.json` giữ nguyên hashes/status cũ và thiếu platformTrust approval,
nên assertProductionPlan vẫn reject trước query. Tests kiểm cả byte binding của
candidate lẫn trạng thái disabled; không coi candidate receipt là admission manifest.

### 9.5. Statistics và capacity

Fresh missing statistics vẫn **đúng hai IDs cũ**, mỗi novel có zero chapter views,
zero retained daily rows/views. Giữ dữ liệu và lazy initialization theo workflow
đã phân tích; không backfill/recalculate. Đây là điều kiện tại snapshot17:14,
phải revalidate lại trước write enablement nếu thời gian/data thay đổi. Không
tuyên bố biết lifetime history đã bị xóa nếu không có evidence.

RO5 snapshot được tái sử dụng, không Production load test/pool probe hoặc tăng
limits. Bảng dưới ghi evidence còn thiếu ở thời điểm final closeout ban đầu;
compute/pool/client limits đã được người dùng bổ sung sau đó, xem mục9.8.

| Evidence cần người có Dashboard cung cấp | Giá trị cần ghi |
| --- | --- |
| Đúng project/compute | project ref sctbtzvlzrhrhqveceln, compute size, timestamp |
| Shared Session Pooler5432 | pool size/session server capacity áp dụng cho user+database, Max client connections |
| Database connections | max server connections và reservations, current/peak toàn project trong window đại diện; usage các service/pools hiện tại |
| Budget vận hành | headroom cần giữ cho website/PostgREST/Auth/Storage/Realtime/CLI; xác nhận đủ thêm5 sessions dài hạn |
| Hosting/process topology | sau khi chọn hosting: đúng1 Node process/pool5, không replicas/worker/rolling overlap; audit phải đóng trước mở pool |

Có thể gửi giá trị text hoặc ảnh đã che URL/password/keys; chỉ xem, không đổi
Dashboard settings. Session quota/pool size không suy ra từ max_connections60
hay snapshot13 sessions. Tham chiếu
[Supabase pooling limits](https://supabase.com/docs/guides/database/connecting-to-postgres/pooling-and-limits).
Giữ acquisition12s/admission6s/execution5s, LOGIN5 và PENDING_HOSTING_SELECTION.

### 9.6. Targeted tests và cleanup

| Nhóm | Evidence |
| --- | --- |
| Canonical/platform, verifier, config/candidate guards | **90/90 PASS** offline, gồm raw tampering, SQL/literal changes, missing provenance, forged attributes/grantor, PUBLIC CREATE, direct/combined capability paths, graph completeness và checked-in plan disabled |
| SQL management guards + full preservation query, constraint truth values và Social trust regression Local | **24/24 PASS** |
| PG18 TEMP CHECK reparsing bổ sung | **5/5 PASS**; đúng bốn renderings, ROLLBACK |
| Targeted Production supplement | PASS, full TLS/READ ONLY/ROLLBACK; không full runtime admission |
| Syntax, candidate bytes và git diff --check | PASS |

**119/119 targeted tests thực chạy cho final candidate**; con số này có regression
cases được rerun, không cộng với 244 cũ thành unique tests. Tái sử dụng 219 RO1
audit tests từ checkpoint trước vì audit logic không đổi; 25 verifier tests trong
244 cũ đã được cập nhật/rerun trong nhóm90. Không lặp Foundation hoặc full BE suites.

Cloud không tạo fixture/Storage object nên không có cloud cleanup/DML. Local TEMP
constraints rollback, disposable Social fixtures/roles cleanup bằng helper đã có;
pool/client đóng. Không để runtime pool hoặc transaction Production mở.

### 9.7. Diff và readiness

Files final task (ngoài hai RO1 audit files đang modified từ lượt trước):

- Runtime Production: `backend/src/database/production-canonical.js`,
  `production-platform-trust.js`, `verify-production.js`; shared
  `backend/src/database/verify-social-privileges.js` chỉ tách nguyên checks cũ.
- Local SQL candidates: `database/proposals/pc02-production-access.sql`,
  `pc02-production-recovery.sql`, `backend/scripts/sql/production-preserved-security.sql`;
  review inventory `database/proposals/pc02-3a-candidate-review.json`.
- Tests: `backend/production-prep-tests/canonical-platform.test.js`,
  `platform-trust.fixture.js`, `constraint-semantics.local.test.js`,
  `management-sql.local.test.js`, `verifier.test.js`, `config-admission.test.js`.
- Docs: báo cáo này, `docs/pc02-3a-production-preflight.md`,
  `docs/pc02-3-production-cutover-runbook.md`.

Trusted Production/Local/Staging manifests, Production policy expressions,
Staging verifier, pool/timeouts, env, frontend/chatbot và cloud giữ nguyên.
SQL proposals chỉ đổi management guards/preservation; không thêm workflow grants.
Receipts/scripts/logs không được stage; Microsoft/ giữ nguyên.

| Finding cuối | Trạng thái |
| --- | --- |
| RO1 typing/offline completeness | RESOLVED_LOCAL, giữ evidence219 |
| Sáu function EOL và implementation | RESOLVED_LOCAL, live8/8 raw binding |
| Constraint unknown mismatch | RESOLVED_LOCAL + LIVE_EVIDENCE_COMPLETE; bốn PG18 parse differences đã tái hiện |
| Trust/membership implementation | RESOLVED_LOCAL; catalog structural match, approval attestation còn pending |
| Statistics lazy-init condition | LIVE_EVIDENCE_COMPLETE tại snapshot; giữ fresh gate trước enablement |
| Independent trusted baseline/SQL hashes | PENDING_APPROVAL; không tự approve manifest |
| Capacity | LIMITS_CONFIRMED; NEEDS_USAGE_AND_HEADROOM_EVIDENCE (mục9.8) |
| Hosting/backup/restore/activation | PENDING_SEPARATE_APPROVAL; activation BLOCKED |

**Một gói còn thiếu trước backup/restore:** (1) owner xác nhận CLI administrative
provenance/lifecycle và reviewer độc lập review source-derived constraints,
function rule, exact management edge, preserved recipe/SQL candidate hashes cùng
platformTrust attestation; (2) usage/headroom còn thiếu ở mục9.8, không yêu cầu
cung cấp lại Nano/pool15/client200; (3)
approval riêng cho fresh backup + verified Local restore, có phạm vi/target/receipts
như runbook. Đây không phải xin lại hướng thiết kế D09–D12 đã duyệt. Hosting/origin
và activation cần chốt trước deployment, không tự đặt làm điều kiện xin quyền tạo
hosting trong task này.

Local source **sẵn sàng review/commit dưới dạng candidate PENDING**, không phải
activation-ready. Tại checkpoint trước candidate closeout, chưa stage/commit/push/merge.
Commit message gợi ý:
`Hoàn thiện preflight và candidate bảo mật Production`.

### 9.8. Dashboard capacity supplement — chưa đủ điều kiện PASS

Người dùng cung cấp ngày02/12/2026 cho Production: **Nano, pool size15
connections/user/database, max pooler clients200**. Đây là evidence do người có
Dashboard cung cấp, không phải công cụ tự truy cập Dashboard. Tài liệu chính thức
ghi Nano có mặc định Database Max Connections60, pooler max clients200 và default
pool size15. Giá trị thực tế vẫn ưu tiên RO5: max_connections60, không suy giới
hạn đang chạy chỉ từ compute tier vì max_connections có thể tùy chỉnh.
[Supabase Compute and Disk — connection limits](https://supabase.com/docs/guides/platform/compute-and-disk#postgres-replication-slots-wal-senders-and-connections).

| Lớp giới hạn | Evidence | Đánh giá pool5 |
| --- | --- | --- |
| Database server | RO5 max_connections60; superuser_reserved_connections3; reserved_connections0 | Ngưỡng ordinary admission57; không dành ba reserved slots cho runtime |
| Shared Session Pooler | Dashboard pool size15/user/database | New runtime pool5 không vượt15; không coi15 là toàn bộ budget của mọi role/pool |
| Shared pooler clients | Dashboard max200 | Riêng candidate thêm tối đa5 client sessions; chưa biết tổng current/peak đang sử dụng200 slots |
| Backend/runtime | Proposal một Express instance, một Node process, một pool max5, LOGIN limit5, không rolling overlap | Giữ nguyên; reserve đủ5 server/client sessions vì Session mode, không giả định transaction multiplexing |

RO5 lúc **07:45:37.536–07:45:43.268 UTC** thấy 13 client backends của database
`postgres`: authenticator4, postgres2 (có auditor), pgbouncer3, supabase_admin2,
supabase_storage_admin2; novely_backend0. Bao gồm idle connections, không chỉ
active SQL. Query có `a.datname=current_database()` và filter tương tự cho tổng
usage, nên không chứng minh usage mọi database. Worker entries được inventory
riêng, không cộng/trừ như hai ordinary client sessions. Không loại auditor hoặc
superuser sessions khỏi13 để tự tuyên bố còn nhiều headroom hơn.

Nếu **giả sử** toàn server chỉ có đúng13 clients như phần snapshot thấy được,
thêm5 sẽ thành18 và phép trừ57−18=39. **39 không phải headroom đã xác minh**:
snapshot không bao phủ other databases, peak traffic, shared-pooler client counts
hoặc các pools/processes khác có thể chạy đồng thời. Số backend sessions trong
pg_stat_activity cũng không cho biết tổng Supavisor clients khi có transaction
pooling. Pooler client limit và server connection limit là hai budget riêng;
Auth/Storage/PostgREST/health services cùng tiêu thụ server capacity.
[Supabase pooling limits](https://supabase.com/docs/guides/database/connecting-to-postgres/pooling-and-limits#connection-limits).

**Còn thiếu đúng các thông số sau, gửi chung một lần, không credential:**

1. **Database Connections:** tổng open client backends current và peak toàn
   server/project, gồm active+idle và mọi database/role/service; kèm khoảng thời
   gian đại diện và thời điểm refresh. Ghi các service/pool khác sẽ cùng chạy khi
   cutover, cùng phần budget tăng thêm chưa nằm trong số peak (nếu không có thì
   xác nhận0). Không chỉ gửi số active queries hoặc số riêng role postgres.
2. **Shared Pooler (Supavisor) Client Connections:** current và peak client
   sessions của đúng shared pooler đang dùng, cùng window/refresh và client
   budget tăng thêm từ thành phần khác (nếu có). Max200 đã biết; chưa có usage.
3. **Headroom được owner chấp thuận:** số slots server và pooler-client cần giữ
   cho biến động/administration/maintenance; không dùng ba superuser-reserved
   slots làm margin cho runtime. Có thể dựa trên representative peaks cộng margin
   hoặc tổng configured budgets có căn cứ; không cần load test Production.

Điều kiện xét PASS trong topology đã chốt, với B/C là measured peak hoặc bound
được review, Δ là các thành phần tăng thêm ngoài baseline và H là margin dương:

```text
B_database_clients + Δ_other_server + 5 + H_database <= 57
C_shared_pooler_clients + Δ_other_clients + 5 + H_pooler <= 200
new_runtime_sessions <= 5 <= pool_size15
```

Không tính một thành phần hai lần nếu đã nằm trong baseline peak. Peak database
và peak pooler phải có window/scope đủ rõ; charts không phải số realtime. Không
chạy đồng thời một audit/harness runtime pool khác với pool5 chính. Điều kiện
không rolling overlap và một process/pool là ràng buộc vận hành của đánh giá này;
chưa chọn hosting không được hiểu là đã có topology deployment thực tế.

**Kết luận: LIMITS_CONFIRMED; CAPACITY_PENDING_USAGE_AND_HEADROOM**, chưa PASS.
Không đổi settings, pool/LOGIN limits, timeout, env hoặc manifest connectionBudget;
không kết nối DB mới, load test, stage/commit/push. Chỉ cập nhật tài liệu; không
chạy lại tests vì không sửa logic. `git diff --check` PASS.

### 9.9. Candidate closeout review

**Local candidate review PASS; không có finding nghiêm trọng cản commit.**
Đối chiếu final-resolution receipt: đủ17 source/log hashes khớp bytes hiện tại,
evidence90+24+5=119 tests PASS; giữ evidence219 audit tests trước đó. Không sửa
logic hoặc chạy lại suites trong closeout.

- Trust yêu cầu independent attestation bind attributes/grantor/identity và full
  capability graph, không blanket whitelist platform roles theo tên. Baseline
  inspection không thay candidate admission hoặc bỏ yêu cầu runtime tồn tại.
- Membership chỉ đúng một owner ADMIN-only incoming edge, không SET/INHERIT hoặc
  outgoing edge; access/recovery/preservation cùng boundary này.
- Canonicalization giới hạn sáu legacy bodies, giữ raw hash, đối chiếu exact LF
  hash đã review; không normalization SQL tùy tiện. Local/Staging trust SQL cũ
  so byte-for-byte giữ nguyên; sáu trusted artifacts không thay.
- Pre-stage scan19 files không thấy credential-like literals hoặc Production
  table data digests. Allowlist gồm source/tests/SQL candidates/reports tại mục9.7
  và hai RO1 audit files; không có Microsoft/, env, receipts hoặc dữ liệu thật.

Trusted manifest vẫn PENDING_INDEPENDENT_REVIEW; capacity vẫn
PENDING_USAGE_AND_HEADROOM dù đã biết Nano/15/200/60. Independent baseline/trust
review, Dashboard usage/headroom, backup/restore approval và hosting/deployment
gates vẫn riêng. Việc stage/commit candidate không phê duyệt Production activation.

Chỉ stage đúng allowlist19 files theo yêu cầu người dùng; kiểm cached diff,
whitespace và secrets trên index trước bàn giao. Không commit/push/merge hoặc
kết nối cloud trong closeout.

### 9.10. Dashboard update và đề xuất Metrics READ ONLY — chưa thực thi

Evidence người dùng cung cấp: Last24h Database Connections hiện7/60, peak nhìn
trên biểu đồ dưới15 nhưng chưa có giá trị chính xác; Live9/60, active queries0,
idle-in-transaction0, blocked0. Memory usage379.67MB, commitment1.2GB với nhãn
SEVERE. Đây là các observations khác thời điểm/scope; không thay RO5 bằng số9,
không coi peak nhìn bằng mắt là verified bound hoặc active queries0 là zero
connections. Timestamp/refresh và exact peak chưa có.

Giả sử snapshot9 bao phủ đủ server, thêm5 sẽ là14, dưới ordinary ceiling57;
đây chưa phải tổng budget/peak/headroom được duyệt. Supavisor client usage vẫn
chưa biết. Giữ một instance/process/pool max5, LOGIN5 và không rolling overlap.

Commitment là kernel Committed_AS so với CommitLimit, khác resident RAM usage;
không kết luận máy đang dùng1.2GB RAM, cũng không tính memory cost của thêm5
sessions từ hai số này. Cần CommitLimit/MemAvailable/swap/OOM và trend để đánh giá
SEVERE. Low connection count không chứng minh đủ memory headroom. Tài liệu Reports
có bảng overview ghi Shared Pooler cho All nhưng mục chi tiết ghi Team/Enterprise;
ghi nhận người dùng không thấy chart trên Free, không coi đó là lỗi thao tác hoặc
cam kết phải upgrade. [Supabase Reports](https://supabase.com/docs/guides/observability/reports).

**Đề xuất không cần cài Prometheus/Grafana hoặc nâng cấp gói:** gọi endpoint scrape
hiện có bằng native HTTPS/fetch rồi lưu numeric samples đã lọc ngoài Git. Metrics
API là snapshot Prometheus exposition, không phải historical range-query API;
một GET không khôi phục exact peak24h. API beta, tên/labels phải discover thực tế.
Theo [Metrics API docs](https://supabase.com/docs/guides/observability/metrics),
endpoint là `https://sctbtzvlzrhrhqveceln.supabase.co/customer/v1/privileged/metrics`,
Basic username `service_role`, password là project Secret API key. Không cần
PostgreSQL admin password hoặc Management API/PAT; không gọi API reveal keys.

**Phạm vi đề nghị approval, chưa được thực hiện:**

| ID | Giới hạn thao tác | Evidence |
| --- | --- | --- |
| M1 — discovery | Đúng1 HTTPS GET endpoint trên, timeout15s, không redirect, không retry; response cap10MiB, vượt cap thì abort | HTTP status, timestamp, HELP/TYPE và samples thuộc allowlist; xác minh project labels khi có, mismatch thì dừng |
| M2 — short sampling, tùy chọn duyệt cùng gói | Sau M1 thành công, tối đa15 GET bổ sung, mỗi lần cách ít nhất60s, không retry; không background daemon | Min/max/time-window của đúng gauges/counter deltas thu được, không gọi là peak24h hoặc peak giữa các lần lấy mẫu |

M1 có thể trả401/403/404 hoặc không expose metrics cần thiết: dừng phần thiếu,
báo giới hạn; không đổi key, mở thêm endpoint, upgrade hay tự mở monitoring stack.
M2 không phải load test, không tạo API traffic nghiệp vụ hoặc runtime DB pool;
chỉ bắt đầu khi phạm vi M2 được duyệt. Không lịch chạy vô hạn.

Credential dự kiến tái sử dụng env Production đã được chỉ định trước tại
`C:/Users/ADMIN/Downloads/.env`: kiểm ACL/path và URL đúng project sau approval,
chỉ nạp `NEXT_PUBLIC_SUPABASE_URL`/`SUPABASE_SECRET_KEY` trong process. Chưa đọc
file/secret trong lượt này. Key có quyền cao; thao tác được phép chỉ GET metrics,
không REST/Storage/admin/Management API. Dùng Basic header trong memory, không
credential trên command line/URL/env con/log; không in header, key hoặc hash key.
Giữ HTTPS hostname/certificate verification chuẩn, không dùng CA PostgreSQL thay
web trust store hoặc tắt TLS verification. Không sửa env Production.

Metric allowlist về ý nghĩa (chỉ nhận khi HELP/TYPE/labels xác minh đúng):

- Tổng PostgreSQL connections theo database/state và configured limits; cộng
  đúng một series family, đủ active+idle, không double-count aggregates/replicas.
- Shared Supavisor clients/server usage và waiting nếu endpoint thực sự expose.
  Metric `pgbouncer_*` không mặc định đại diện Supavisor. Sample chính thức ở
  [supabase-grafana metrics](https://github.com/supabase/supabase-grafana/blob/main/metrics.md)
  có PgBouncer/DB metrics; đó không phải bảo đảm shared metrics có trên project.
- Memory Committed_AS, CommitLimit, MemAvailable/MemTotal, swap used/size và
  swap-in/out/OOM counters nếu có. Ví dụ tên ứng viên từ node exporter:
  `node_memory_Committed_AS_bytes`, `node_memory_CommitLimit_bytes`,
  `node_memory_MemAvailable_bytes`, `node_vmstat_oom_kill`; không giả định tồn tại.
  Counter một điểm không chứng minh OOM/swap đang tăng; cần delta/time window.

Endpoint trả toàn bộ exposition mỗi GET. Chỉ xử lý body trong memory, không lưu
full raw response có thể chứa labels nhạy cảm; persist allowlisted numeric series
và labels vận hành đã lọc. Không query text, user rows, IP, object keys hoặc secret
values trong receipts/chat. Receipt ngoài Git dưới C:/Novely_Backups/ với ACL
ADMIN/SYSTEM, UTC timestamps, source SHA/dirty-source hashes, HTTP status, metric
scope/units, missing-series markers và receipt hash. Thiếu series ghi UNAVAILABLE,
không đổi thành0; project labels không có thì ghi limitation, không bịa identity.

Kết quả dự kiến: bổ sung exact current usage, sampled peaks và memory indicators;
không tự tạo trusted baseline hoặc đánh dấu capacity PASS. Nếu shared metrics
vắng mặt, vẫn cần nguồn shared-client evidence riêng được duyệt (Dashboard export
hoặc Supabase xác nhận khả năng truy cập); không tự mở rộng sang Management API.
Nếu memory SEVERE chưa được giải thích hoặc không có headroom thì giữ resource
gate activation pending, kể cả connection counts còn xa60/200.

**Local candidate closeout vẫn PASS và có thể commit độc lập.** Không sửa runtime,
trusted manifest, SQL, settings hoặc dependencies; reuse119/219 test evidence.
Lượt này chỉ cập nhật report/runbook và đồng bộ staged documentation theo phạm
vi closeout đã cho phép. Chưa gọi Metrics API, đọc secret, thay cloud hoặc commit.

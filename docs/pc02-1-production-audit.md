# PC02.1 — Production Database Audit

Ngày 02/12/2026.

**PASS — Audit evidence complete with accepted historical provenance limitations.**

Theo evidence đã ghi nhận, Production admin audit hoàn tất READ ONLY và
fresh Social Staging runtime admission PASS. PC02.1c không chạy lại cloud,
không chứng nhận các output lịch sử đạt predicates COMPLETE mới.
Hai metrics dữ liệu legacy vẫn cần quyết định xử lý.
Chưa phê duyệt Production runtime cutover.

Final closeout: người dùng đã phê duyệt D01–D08 về hướng thiết kế và chấp nhận
giới hạn provenance lịch sử nêu dưới đây. PC02.1 được đóng ở phạm vi audit:
167/167 offline tests PASS và fresh Staging admission PASS thủ công đã được
ghi nhận. Không chạy lại audit/test trong closeout, không triển khai PC02.2.

### Provenance và receipt (PC02.1c, 02/12/2026)

- Source Git HEAD khi hardening: `ec6a748330154d137f4a84c10dfb6bbf752191ac`.
  Đây là base đã commit; tại thời điểm hardening, audit runner và báo cáo còn
  **untracked**, không thuộc nội dung commit này. Closeout chỉ stage ba file
  audit để người dùng tự commit; không dùng base SHA làm SHA thực thi audit lịch sử.
- Báo cáo cũ chỉ ghi ngày 02/12/2026; chưa xác minh được timestamp chính xác,
  đường dẫn raw output Production/Staging hoặc source bytes/SHA đã thực thi.
  Fresh admission PASS sau khi dừng Backend là evidence thủ công do người dùng
  cung cấp. Giữ nguyên kết quả này với limitation, không gán timestamp/SHA mới.
- Receipt D08: `C:/Novely_Backups/pc02-1-production-data-fingerprints-20261202.json`.
  Có đủ 21 table counts/fingerprints (12.233 rows), project ref, timestamp
  **trích xuất** `2026-12-02T05:05:47.2760506Z`, hash của báo cáo nguồn trước chỉnh sửa, base SHA và trạng thái
  untracked của runner/báo cáo. Timestamp audit và SHA thực thi lịch sử để NULL.
  Receipt này bảo toàn evidence đã có, không phải fresh database snapshot.
- Đã đọc lại và đối chiếu đủ 21 entries trước khi bỏ data hashes khỏi báo cáo.
  ACL file tắt inheritance, chỉ current Windows user và SYSTEM có FullControl;
  sandbox account không đọc được file. Không đổi ACL thư mục hoặc credential.
- Runner hiện ghi auditWindow bắt đầu/kết thúc mỗi transaction, source provenance
  (HEAD, runner Git status và SHA-256 bytes thực tế) cho **lần chạy tương lai**.
  Runner không tự lưu output: `receiptPath=null` và limitation rõ ràng cho tới khi
  raw stdout được lưu ngoài Git bằng quy trình có ACL hạn chế. Không tự gắn
  đường dẫn D08 cũ vào output audit mới.

Evidence completeness chỉ xác nhận đủ trường audit hợp lệ. Nó không đồng nghĩa
activation eligibility, không chứng nhận mọi anomaly bằng 0, không thay approval
DDL/GRANT hoặc cutover. Người dùng đã chấp nhận limitation provenance này để
đóng PC02.1; không suy diễn rằng output lịch sử đã được runner mới chứng nhận.

## 1. Phạm vi và cách xác thực

Chỉ truy vấn catalog, quyền hiệu lực, metadata, số đếm và checksum trong các
transaction `READ ONLY`. Không ghi dữ liệu, chạy migration, DDL, GRANT/REVOKE,
tạo role, thay env, gọi Storage API có quyền ghi, hoặc thay website/Vercel.
Không in hay lưu credential vào output, báo cáo hoặc Git.

Production runtime và admin audit được xác minh riêng trước khi kết nối:

| Thuộc tính | Evidence |
| --- | --- |
| Supabase project | `sctbtzvlzrhrhqveceln` |
| Pooler | `aws-0-ap-southeast-2.pooler.supabase.com:5432` |
| Database | `postgres` |
| Runtime role | `novely_backend` từ local runtime config; không dùng admin credential làm runtime |
| Audit role | `postgres.sctbtzvlzrhrhqveceln`, chỉ dùng trong tiến trình audit |
| TLS | TLS encrypted; CA chain và hostname được xác minh (`verify-full` semantics) |
| CA | Supabase Root 2021 CA, SHA-256 `700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7`; còn hạn tới 26/04/2031 |
| Server | PostgreSQL 17.12 (`170012`) |
| Project GUC | `supabase.project_ref` trả NULL; target được pin bằng project ref trong config, pooler hostname, pooler username và TLS hostname, không dựa riêng vào GUC |

Admin password được đọc từ file local có ACL hạn chế, chỉ trong tiến trình;
không in/log/lưu giá trị hoặc sử dụng trong ứng dụng. Runner pin project,
hostname, username, port và CA; xác nhận TLS certificate/hostname trước khi
truy vấn. Admin transaction dùng `REPEATABLE READ READ ONLY` và kết thúc bằng
`ROLLBACK`. Không có row payload được xuất.

## 2. Production runtime role — live, READ ONLY

`novely_backend` có LOGIN, `NOINHERIT`, connection limit 5; không SUPERUSER,
CREATEDB, CREATEROLE, REPLICATION hoặc BYPASSRLS; không có role membership khác.
Role settings theo database:

```text
default_transaction_read_only=on
search_path=pg_catalog, public
TimeZone=UTC
statement_timeout=15s
```

Role có database CONNECT/TEMP và `public` USAGE, nhưng không database CREATE hoặc
`public` CREATE. Không thấy quyền vào application schema khác. `PUBLIC CREATE`
trên schema `public` tắt; các quyền quản trị còn lại thuộc các role/platform
owner có sẵn, không được thay đổi.

| Quyền hiệu lực của `novely_backend` | Kết quả live |
| --- | --- |
| Public tables | SELECT duy nhất trên `genres`; không SELECT trên 20 bảng còn lại |
| `genres` columns | SELECT 4 cột `genre_id`, `name`, `slug`, `description` |
| INSERT / UPDATE / DELETE | Không có |
| TRUNCATE / REFERENCES / TRIGGER / MAINTAIN | Không có |
| Sequence USAGE / SELECT / UPDATE | Không có |
| Storage `storage.buckets`, `storage.objects` | Không có quyền SELECT hoặc DML |
| Đọc được bằng runtime | 24 dòng `genres`; không đọc user/application rows khác |

`genres` bật RLS, `FORCE RLS` tắt, và policy duy nhất là
`genres/novely_backend_genres_select`, command SELECT, role `novely_backend`,
`USING (true)`. Live catalog cho thấy cả 21 public tables đều bật RLS,
`FORCE RLS` tắt; không đồng nghĩa mọi bảng đều có policy cho runtime.

Có 8 public functions, owner `postgres`, tất cả `SECURITY INVOKER`:

- `novely_sync_legacy_content()` và `novely_sync_chapter_content()` chỉ có
  EXECUTE cho owner.
- `recalc_counters()`, `set_updated_at()` và bốn counter trigger functions có
  EXECUTE hiệu lực cho runtime qua ACL `PUBLIC`/các API roles.
- Sáu hàm trên không phải `SECURITY DEFINER`; trigger functions chỉ được gọi
  thông qua trigger. Tuy nhiên `recalc_counters()` là hàm thường và EXECUTE
  rộng cần được review cùng definition/ACL khi có admin audit; không thay ACL
  trong PC02.1.

`pg_default_acl` hiện có default grants trong schema `public` cho creator
`postgres` và `supabase_admin`: table defaults gồm các quyền DML/DDL ACL thông
thường, sequence defaults gồm USAGE/SELECT/UPDATE và function defaults gồm
EXECUTE cho `anon`, `authenticated`, `service_role` cùng owner. Đây là default
privileges của creator, không phải quyền DML đã cấp cho `novely_backend`. Không
REVOKE global/default ACL trong audit này; mọi function mới phải harden ACL trên
chính object mới như các proposal BE04–BE06 đã làm.

## 3. Production metadata và dữ liệu — admin READ ONLY audit

Admin catalog/data audit hoàn tất với target/TLS đã xác minh. Thống kê:

| Metadata | Kết quả |
| --- | ---: |
| Public tables / indexes / table triggers | 21 / 70 / 14 |
| Invalid / not-ready indexes | 0 |
| Constraints | 103: 21 PK, 34 FK, 37 CHECK, 11 UNIQUE |
| Unvalidated constraints | 0 |
| Public functions | 8 |
| Policies | 1 |
| Sequences | 10 |
| Event triggers | 6 platform triggers, owner `supabase_admin`; không thay đổi |

Tất cả 21 public tables bật RLS, không bảng nào FORCE RLS. Chỉ policy public
table là `genres/novely_backend_genres_select` (SELECT, role `novely_backend`,
`USING (true)`). Admin catalog đã đọc ACL bảng/cột/sequence/schema/function,
role attributes và memberships, database/schema settings, default ACL, function
owner/security/EXECUTE, definition SHA-256, triggers, constraints, indexes và
trust flags.

`novely_backend` vẫn chỉ có effective table-level SELECT trên `genres`, không
có DML hay sequence rights. `genres.description` được xác nhận live là `text`,
nullable, không default; quyền SELECT bảng hiện tại bao gồm cột này.

`pg_default_acl` trả 96 ACL rows trên các creator/schema đã kiểm tra. Default
grants của `postgres` và `supabase_admin` rộng theo cấu hình Supabase; không
được suy thành quyền đã cấp cho runtime. Public schema CREATE không có trên
API/runtime roles; các quyền CREATE/trust đặc biệt thuộc owner/platform roles.
Đã liệt kê 26 role-membership edges; `novely_backend` không là member của role
khác. 637 relation ACL rows được kiểm tra; không có explicit column ACL rows.

Cả 8 public functions owner `postgres`, `SECURITY INVOKER`; không có
`SECURITY DEFINER`. Hai nội dung-sync trigger functions chỉ owner có EXECUTE.
Sáu functions còn lại có effective EXECUTE qua `PUBLIC`/API ACLs, bao gồm
`recalc_counters()`; đây là delta cần review theo từng function, không phải
quyền DML của runtime. Không gọi function và không sửa ACL. Không áp dụng
global REVOKE/default-ACL thay đổi trong PC02.1.

### Row counts, fingerprints, đồng bộ nội dung và legacy

Aggregate trên cả 21 public tables, tổng cộng 12,233 rows; fingerprint là
SHA-256 trên hash của từng `row_to_json` rồi aggregate theo hash đã sort. Chỉ
xuất counts/checksums, không xuất row data. `bookshelves.reading_status` NULL
ở 642/642 rows, non-NULL=0;
phù hợp schema nullable/no-default và không backfill giá trị suy đoán.

21 data fingerprints đã chuyển sang receipt D08 bên trên, đối chiếu readback và
ACL trước khi loại khỏi báo cáo. Bảng dưới chỉ giữ aggregate counts; không lưu
data hashes trong tài liệu Git. Evidence cũ khác được giữ nguyên.

| Bảng | Rows |
| --- | ---: |
| bookshelves | 642 |
| chapter_contents | 1055 |
| chapter_likes | 2101 |
| chapters | 1055 |
| comments | 1749 |
| follows | 746 |
| forum_category | 0 |
| forum_comment | 0 |
| forum_post | 0 |
| forum_reaction | 0 |
| forum_report | 0 |
| genres | 24 |
| interact_novel | 60 |
| interact_novel_day | 1410 |
| novel_genres | 124 |
| novel_likes | 743 |
| novels | 62 |
| profiles | 203 |
| reading_progress | 1530 |
| reviews | 526 |
| users | 203 |

Audit integer primary-key columns across the public tables found zero IDs
`<= 0`; this includes `genres`, so no non-positive legacy genre IDs exist in
Production. All 10 owned sequences were inspected read-only; none lagged the
maximum stored ID (empty Forum sequences remain uncalled at their start values).
All 103 constraints are validated. Chapter content missing/mismatch and
cross-chapter comment parents are all 0. Published chapter count, last-chapter
timestamp, novel like, both user follow counters, chapter like and active
chapter comment counter mismatches are all 0. `interact_novel.view` matches the
sum of chapter `count_view` for all 60 statistics rows, but differs from the
sum of daily `count_view` for 51/60 rows: lifetime > daily in all 51, daily >
lifetime in 0, equal in 9. Daily data ranges 24/10/2026–22/11/2026. This is an
unreconciled daily-vs-lifetime rollup, not proven corruption: historical
retention/coverage semantics are not documented by this audit. Preserve it and
resolve expected coverage before any repair.

**Missing statistics is 2**, both rows aggregate under `published=true`,
`status=ongoing`; one has `created_at` on/after 27/11/2026 00:00 UTC. Historical
BE02.4 measured 1 at 09:13 UTC on 27/11. This date-level aggregate does not
prove that row was created after the exact historical snapshot, nor whether the
same legacy row remains. The change is not repaired or recalculated here;
investigate the source/record chronology in PC02.2 before deciding whether to
preserve or separately approve a narrowly scoped repair.

Evidence lịch sử trong [BE02.4](be02-4-production-acceptance.md) ngày
27/11/2026 cho biết backup/restore và dry-run rollback đã PASS; 16 legacy table
fingerprints giữ nguyên; content mismatch/missing content/cross-chapter parent
đều 0; `missing_statistics=1` được giữ nguyên, không tự recalc. Receipt lưu lại
không chứa checksum per-table để so byte-for-byte với fingerprint hiện tại.

## 4. Social Staging candidate — đối chiếu live, READ ONLY

Đã pin target `bcttdqldlvqtmepxhxwz`,
`aws-1-ap-northeast-1.pooler.supabase.com:5432`, database `postgres`, CA/TLS
được xác minh. Dùng Staging admin credential có sẵn chỉ trong process local;
transaction `REPEATABLE READ READ ONLY`, không lưu row payload.

| Candidate metadata | Live result |
| --- | ---: |
| Tables / indexes / table triggers | 21 / 70 / 14 |
| Public functions / policies | 16 / 44 |
| Runtime column-grant rows / table DELETE grants | 156 / 13 |
| Sequences / runtime sequence rights | 10 / 0 |
| Invalid indexes / unvalidated constraints | 0 / 0 |
| Social function ACL/trust verifier | PASS |
| Staging plan schema fingerprints: tables, columns, constraints, indexes, triggers | 5/5 khớp |

Verifier nguyên trạng `verifySocialStaging` ban đầu gặp SQLSTATE
`53300` do connection exhaustion (5/5).

Sau khi xác nhận và dừng đúng Express Backend Staging local,
người dùng kiểm tra lại session và thực hiện fresh admission
trong transaction READ ONLY.

Kết quả ngày 02/12/2026:

- TLS: PASS.
- STAGING SOCIAL ADMISSION: PASS.
- Không tăng connection limit.
- Không thay đổi database hoặc verifier.
- Backend Staging local hiện đã dừng.

Theo kết quả thủ công được cung cấp, connection exhaustion đã được giải quyết
cho lần kiểm tra đó; raw receipt/timestamp/source chưa được xác minh độc lập.
Không diễn giải PASS thủ công thành output COMPLETE của runner đã harden.

Staging hiện không có `genres.description`; vì vậy Production có thêm cột so
với candidate columns baseline. Candidate strict column hash sẽ khác nếu áp
dụng nguyên trạng. Không sửa manifest/verifier hoặc cập nhật hash để ép PASS.
Staging còn có event trigger `ensure_rls`/`rls_auto_enable`; Production hiện có
6 platform event triggers và không có trigger đó. Không sao chép platform event
trigger Staging sang Production.

### Staging row counts và dữ liệu legacy

Các số dưới đây là Staging candidate hiện tại, **không phải Production counts**.
Đã tính aggregate row fingerprints cho 21 bảng trong transaction chỉ đọc; hash
row-level không đưa vào Git hoặc báo cáo để tránh phát tán fingerprint dữ liệu.

| Bảng | Rows | Bảng | Rows | Bảng | Rows |
| --- | ---: | --- | ---: | --- | ---: |
| bookshelves | 1 | chapter_contents | 2 | chapter_likes | 1 |
| chapters | 2 | comments | 1 | follows | 1 |
| forum_category | 0 | forum_comment | 0 | forum_post | 0 |
| forum_reaction | 0 | forum_report | 0 | genres | 3 |
| interact_novel | 1 | interact_novel_day | 1 | novel_genres | 2 |
| novel_likes | 1 | novels | 2 | profiles | 3 |
| reading_progress | 1 | reviews | 1 | users | 3 |

Metrics được tính theo semantics runtime hiện tại (novel chapter count chỉ tính
chapter `published`):

- Missing `chapter_contents`: 0; nội dung khác byte: 0.
- Comment parent sai chapter: 0.
- Mismatch `novels.count_chapter`, `last_chapter_at`, novel/chapter like
  counters và chapter comment counters: 0.
- Missing statistics row: 1, được giữ nguyên như legacy data; không tự sửa.

### Storage

Production Storage catalog được đọc read-only trực tiếp qua admin DB connection;
không gọi Storage API, không đọc object key/name/content.

| Bucket | Public | File limit | Allowed MIME | Objects |
| --- | --- | ---: | --- | ---: |
| `avatars` | true | 2,097,152 bytes | PNG/JPEG/WebP | 1 |
| `covers` | true | 2,097,152 bytes | PNG/JPEG/WebP | 2 |

`storage.buckets` và `storage.objects` đều RLS-enabled, not FORCE, owner
`supabase_storage_admin`. Không có policies trên hai bảng trong `storage`;
database table ACLs cho API roles vẫn rộng, vì vậy RLS/policy và privileged
`service_role` bypass mới là security boundary, không phải raw grants. Không có
Storage SQL grants cho `novely_backend`. `public=true` cho phép public object
download behavior của Storage; không chứng minh anonymous upload/list/update.

Social Staging hiện có cả hai bucket public, 1 object/bucket. `avatars` limit
khớp 2,097,152 bytes; `covers` limit là 768,000 bytes theo candidate plan
[`be04-6-covers-plan.json`](../database/proposals/be04-6-covers-plan.json),
khác Production 2,097,152. Candidate cover plan đang `PROPOSAL_ONLY_NOT_APPLIED`
và deny Production; không được áp dụng nguyên trạng. Chênh lệch cần xác nhận
trước rollout; không thay bucket, policy hoặc object trong PC02.1.

## 5. Production so với Social Staging candidate

| Surface | Production hiện tại | Social Staging candidate | Kết luận |
| --- | --- | --- | --- |
| Runtime identity | `novely_backend`, read-only, genres SELECT | `novely_auth_staging`, Auth/User/Novel/Library/Social union | Không đổi role hoặc mượn Staging mode |
| RLS/policies | 21 RLS bật; 1 policy genres | 44 policies | Delta lớn; cần Production baseline+SQL riêng |
| Column/table grants | Chỉ genres SELECT; không DML/sequence | 156 column grants, 13 DELETE, 0 sequence rights | Không GRANT rộng; audit từng grant/policy |
| Functions | 8 invoker; 6 có EXECUTE hiệu lực qua PUBLIC/API ACL | 16 public functions, gồm 7 candidate backend helpers và Staging platform-specific function | Review source, owner, body, default ACL và effective EXECUTE |
| Genre schema | `description text NULL DEFAULT NULL`; runtime SELECT được | Không có `description` | Không chạy lại migration; cần production-specific admission fingerprint |
| Event triggers | 6 Supabase platform triggers | 7, gồm `ensure_rls` | Giữ nguyên platform objects; không copy từ Staging |
| Data/fingerprints | Counts + SHA-256 per-table; content/relational counters 0; `missing_statistics=2`; daily-vs-lifetime view differs for 51/60 stats rows | Counts/fingerprints và mismatch metrics nêu trên | Dataset riêng; không đồng nhất row hashes; giữ nguyên hai metrics chưa giải thích |
| Storage | Public avatars/covers; 1/2 objects; no storage policies; both RLS | Public buckets; 1/1 objects; covers limit 768000 | D06 đã duyệt giữ Production 2 MiB, Backend giới hạn 750 KiB; không đổi ở audit |

## 6. Runtime Production và least-privilege delta đề xuất

**Chưa có SQL delta Production được duyệt hoặc thực thi.** Production hiện có
`novely_backend`; không tạo lại role, không chạy lại
[`be02_5-runtime-role.sql`](../database/proposals/be02_5-runtime-role.sql).
Role này hiện là baseline Foundation an toàn, nhưng không đủ quyền BE03–BE06.

Hướng thiết kế D01–D08 đã được người dùng phê duyệt khi đóng PC02.1; các bước
dưới đây chưa phải SQL hoặc approval thực thi PC02.2:

1. Giữ `novely_backend` hiện tại làm runtime Foundation read-only, không thay
   password hoặc role settings hiện có.
2. Nếu Production cần Express BE03–BE06 có ghi, dùng **một Production LOGIN
   role riêng** (tên đề xuất `novely_runtime_prod`), `NOINHERIT`, không
   SUPERUSER/CREATEDB/CREATEROLE/REPLICATION/BYPASSRLS, không memberships,
   không ownership. Chọn `CONNECTION LIMIT` từ measured Vercel/DB pool budget;
   không sao chép mù limit 5 của role Staging khi Staging đã chạm 5/5. Chỉ mở
   quyền sau khi Production snapshot đã khớp baseline và admission verifier
   Production riêng được duyệt.
   Role mới cần database-scoped `default_transaction_read_only=off`,
   `search_path=pg_catalog,public,pg_temp`, UTC và bounded statement timeout;
   không đổi default hiện tại của `novely_backend` hoặc database/global settings.
3. Không đưa Staging role/password hoặc `supabase-social-staging` profile sang
   Production. Không cấp `service_role`, `BYPASSRLS`, schema CREATE, sequence
   rights, global grants, hoặc quyền ghi `users.role`/novel trực tiếp.
4. Tạo Production-specific SQL delta từ các proposal đã review:
   [BE03 Auth/User](../database/proposals/be03-5b-staging-auth-user-role.sql),
   [BE04 read](../database/proposals/be04-6-novel-read-access.sql),
   [BE04 write](../database/proposals/be04-6-novel-write-access.sql),
   [BE05 Library](../database/proposals/be05-library-access.sql),
   [BE06 Social](../database/proposals/be06-social-access.sql).
   Các file là candidate/placeholder và một số precondition chỉ phù hợp
   Staging; **không chạy nguyên trạng trên Production**. Giữ nguyên policy
   `novely_backend_genres_select`, Supabase platform event triggers và grants
   hiện hữu trừ khi có thay đổi riêng từng object được review; không mở rộng
   quyền bằng cách sao chép Staging. BE05 chỉ thay các policy BE04 dự kiến trên
   hai bảng riêng tư. Chỉ cấp đúng table/column actions và sequence rights
   được review; functions mới phải loại `PUBLIC`/named default EXECUTE không
   cần thiết trên chính functions đó. Review EXECUTE riêng của
   `recalc_counters()` và năm function còn lại reachable qua `PUBLIC` sau khi
   xác nhận callers; không revoke global.
5. Storage buckets/policies/keys là rollout tách biệt, không cấp SQL quyền
   `storage.*` cho PostgreSQL runtime. Đối chiếu Production trước với
   [avatar storage plan](../database/proposals/be03-5b-staging-storage-plan.json)
   và [cover plan](../database/proposals/be04-6-covers-plan.json); không tạo
   bucket hoặc upload object ở PC02.1.

Tách role theo D01 đã được phê duyệt về thiết kế: giữ `novely_backend` read-only,
dùng `novely_runtime_prod` riêng cho mutable runtime. Chưa tạo role/cấp quyền;
SQL delta, connection budget, admission và recovery vẫn cần review trước thực thi.

## 7. Genre description compatibility

- Production column tồn tại live: `text`, nullable, không default.
  Không chạy lại migration bổ sung cột.
- Live quyền Production xác nhận `novely_backend` có table-level SELECT trên
  `genres`, bao gồm `description`. Backend genre DTO hiện vẫn chỉ trả
  `genre_id/name/slug`; không cấp thêm quyền chỉ để đổi DTO.
- Staging Social candidate chưa có cột. Strict column fingerprints cần một
  Production-specific reviewed baseline; không nới verifier hoặc sửa hash để
  lờ cột bổ sung.
- Việc chatbot query/hiển thị descriptions và Production API/provider config là
  quyết định rollout riêng, không được xác nhận bởi database audit này.

## 8. Backup, verification và rollback cho PC02.2

### Backup

BE02.4 có backup/restore evidence ngày 27/11/2026; dump đó không thay backup
fresh trước một thay đổi mới. PC02.1 không tạo backup mới. Trước bất kỳ DDL/
privilege change nào, tạo custom-format backup mới vào thư mục secure ngoài
repository, kiểm `pg_restore --list`, restore vào disposable Local database và
đối chiếu metadata/fingerprints; giữ receipt/hash, không commit dump hoặc secret.

### Verification gates

1. Re-attest project/host/port/database/role/PG17/TLS CA; không dựa riêng vào
   `supabase.project_ref` GUC.
2. Trong snapshot `READ ONLY`, thu role/membership/effective ACL, database và
   schema trust, RLS/policies, default ACL, function owner/definition/security
   config/direct+effective EXECUTE, triggers/event triggers, constraints,
   indexes, sequences và 21 row counts/fingerprints.
3. Kiểm content sync, legacy fingerprints, counter semantics và Storage
   buckets/policies/object counts; bảo toàn legacy anomalies thay vì tự recalc.
4. So sánh baseline Production với delta đã duyệt và Social candidate; dừng khi
   khác biệt chưa giải thích được (đặc biệt `genres.description`, policy/event
   trigger, `missing_statistics`, daily-view coverage).
5. Chỉ sau backup, preflight, SQL/hash review và approval riêng mới được triển
   khai trong checkpoint được phép; xác nhận candidate bằng independent
   Production LOGIN/admission verifier trước khi bật traffic.

### Rollback

Chỉ dùng inverse được review cho đúng objects tạo/thay trong lần apply; rollback
transaction nếu bất kỳ gate nào fail trước COMMIT. Nếu đã commit, dừng traffic
runtime mới và thực hiện controlled recovery theo baseline đã lưu. Không dùng
`DROP OWNED`, broad REVOKE, reset sequence, `recalc_counters()`, data repair,
`CASCADE`, hoặc khôi phục toàn database để che sai lệch ACL/data. BE06 inverse
chỉ xóa bốn functions mới; BE05/BE04 recovery cần Production-specific snapshot
và SQL được duyệt riêng.

## 9. Điều kiện còn lại trước activation/cutover

1. REPORTED RESOLVED — Fresh Staging runtime admission PASS sau khi giải phóng
   connection budget, theo evidence thủ công. Còn limitation provenance nêu ở đầu
   báo cáo đã được người dùng chấp nhận khi closeout; không chạy lại admission
   hoặc chứng nhận trạng thái cloud mới trong closeout.

2. D01 đã duyệt **role strategy**: giữ Foundation `novely_backend` read-only,
   dùng role riêng `novely_runtime_prod`. Cần chuẩn bị/review SQL delta và đo
   connection budget; chưa có approval tạo role hoặc mở quyền Production.
3. Có 51/60 novel stats rows mà lifetime `interact_novel.view` lớn hơn tổng
   daily views; daily series kết thúc 22/11. Chốt retention/coverage semantics
   trước khi kết luận lỗi hoặc đề xuất sửa; không cập nhật daily counters trong
   PC02.1.
4. `missing_statistics=2`, so với 1 ở BE02.4; một row có `created_at` trong
   ngày 27/11 trở đi nhưng aggregate chưa xác định nó có sau thời điểm audit
   09:13 UTC hay không. Cần xác minh chronology và quyết định giữ nguyên/điều
   tra hay xin approval riêng cho data repair; không chạy `recalc_counters()`
   hoặc sửa record trong PC02.1.
5. D05 đã duyệt giữ genre description và xây dựng Production admission riêng (Production có
   `genres.description`, Staging candidate không có); không nới verifier/
   manifest. Chốt riêng nếu ứng dụng nào sẽ query/hiển thị cột này.
6. D06 đã duyệt giữ covers Production 2,097,152 bytes và Backend giới hạn
   768,000 bytes; cần kiểm chứng cấu hình thực tế trước cutover.
   Không đổi public flag/policy/objects trong PC02.1.
7. Trước bất kỳ DDL/GRANT nào cần fresh verified backup + restore receipt,
   scoped SQL/hash review, admission verifier Production-specific, approver và
   rollback owner. PC02.1 không yêu cầu hoặc sử dụng phê duyệt ghi cloud.

## 10. D01–D08: đã phê duyệt hướng thiết kế, chưa duyệt activation

| ID | Phương án | Trạng thái |
| --- | --- | --- |
| D01 | Role riêng `novely_runtime_prod`, giữ `novely_backend` read-only; đo connection budget trước cutover | Thiết kế đã duyệt; chưa tạo role/cấp quyền |
| D02 | Giữ nguyên 642 bookshelf NULL, không backfill `plan_to_read` | Thiết kế đã duyệt; không thay dữ liệu |
| D03 | Giữ `missing_statistics=2`, điều tra chronology trước cutover | Thiết kế đã duyệt; chưa phê duyệt repair |
| D04 | Bảo toàn lifetime/daily views lịch sử; xác minh semantics | Thiết kế đã duyệt; chưa phê duyệt recalc |
| D05 | Giữ `genres.description`, admission Production riêng | Thiết kế đã duyệt; chưa triển khai verifier/manifest Production |
| D06 | Giữ covers Production 2 MiB; Backend chặn upload quá 768000 bytes (750 KiB) | Thiết kế đã duyệt; chưa đổi bucket/config |
| D07 | Fresh backup và verified restore trước activation | Thiết kế/gate đã duyệt; chưa thực hiện backup/restore mới |
| D08 | Chi tiết data fingerprints ngoài Git, ACL hạn chế | Thiết kế đã duyệt; archival local PC02.1c hoàn tất, không cấp quyền cloud |

## 11. PC02.1c — hardening và kiểm thử offline

- Runtime admission audit dùng `SET LOCAL statement_timeout='15000ms'` (15s),
  khớp yêu cầu của `verifySocialStaging`; không thay verifier hoặc manifest.
  Admin audit giữ timeout 60s. READ ONLY, TLS và ROLLBACK giữ nguyên.
- Hai predicates COMPLETE yêu cầu target pin (ref/host/port/database/role/CA),
  identity PG17, TLS authorized/encrypted, READ ONLY, auditWindow và exact table
  names, đủ 21 counts/SHA-256, metadata/schema hashes, ACL/membership/default ACL,
  functions, policies, event triggers, schema trust, integrity metrics, Storage
  buckets/RLS/policies/effective rights. Thiếu trường hoặc malformed trả false.
- Metadata hash ràng buộc snapshot catalog/ACL thu được; không phải approved
  Production baseline. Production trust/function inventory là observational
  `OBSERVED_NOT_CANDIDATE`, không gọi Staging verifier trên Production.
  Predicate schema trust độc lập cùng logic PUBLIC CREATE, effective CREATE,
  USAGE/SET ROLE/ADMIN OPTION với verifier; existing owners được ghi nhận,
  không tự trở thành owner được duyệt cho Production SECURITY DEFINER mới.
- Staging còn yêu cầu Social function/trust verifier PASS, actual schema hashes
  khớp manifest, fresh runtime LOGIN admission cùng auditWindow, đúng verifier,
  role/TLS/READ ONLY/15s. Status PASS đơn lẻ hoặc skipped không đủ.
- Integrity yêu cầu tất cả metrics có số đếm hợp lệ, không bắt anomaly bằng 0.
  Storage policies rỗng hợp lệ khi query có kết quả rỗng; missing policies,
  rights hoặc bucket/RLS fields không hợp lệ. SQL Storage chỉ là catalog evidence,
  không chứng minh Storage HTTP hoạt động hoặc cho phép anonymous writes.
- Callback không thể ghi đè identity/TLS/window đã guard. Client được đóng cả
  khi connect thất bại. Import runner cho test không gọi `main()`/đọc credential.

Kiểm thử offline PC02.1c: **167/167 PASS**, không skip — 155 test cases audit
hardening mới và 12 test cases admission/hash hiện có. Hai file JavaScript qua
`node --check`. Whitespace check áp dụng riêng ba file untracked (không chỉ dựa
vào `git diff --check`, vốn không kiểm tra untracked).

```text
node --test backend/staging-prep-tests/production-audit.test.js backend/social-tests/admission.test.js backend/library-tests/admission.test.js backend/staging-prep-tests/admission-mode.test.js backend/staging-prep-tests/novel-admission.test.js
```

Test dùng synthetic receipts và fake clients để kiểm tra session setup,
ROLLBACK/cleanup, positive evidence, missing/malformed identity/TLS/metadata/
integrity/Storage, stale/skipped runtime admission và nonzero legacy anomalies.
Đây không phải verifier PASS giả trong runtime và không thay live admission.
Log local ignored: `backend/.local/pc02-1c/offline-tests.log`.
Receipt provenance cho riêng offline checks:
`backend/.local/pc02-1c/offline-review-receipt.json` (timestamp, HEAD,
runner Git status, hashes của runner/test đã kiểm tra và actual receipt path).
Không dùng receipt offline này thay raw receipts audit cloud lịch sử.
Không chạy Production audit, Staging live tests hoặc BE01–BE06 acceptance suites.

Mức sẵn sàng sau final closeout: **PC02.1 PASS, audit evidence complete với
historical provenance limitations đã được người dùng chấp nhận**. Hardening
local và D08 hoàn tất; giữ evidence 167/167 offline tests PASS và fresh Staging
admission PASS thủ công, không gán provenance suy đoán hoặc chứng nhận output
lịch sử bằng runner mới. Không chạy lại audit/test đã PASS khi chỉ sửa tài liệu.

Audit completion không phải Production activation eligibility. D01–D08 đã duyệt
hướng thiết kế; điều tra `missing_statistics=2`, bảo toàn daily/lifetime views,
fresh backup/verified restore, fresh preflight và Production-specific SQL/
admission/recovery review vẫn là các điều kiện trước activation/cutover.
Chưa phê duyệt hoặc triển khai PC02.2, không có approval ghi cloud trong closeout.

Files trong phạm vi:

- `backend/staging-prep-tests/production-audit.pg17.mjs`
- `backend/staging-prep-tests/production-audit.test.js`
- `docs/pc02-1-production-audit.md`

Receipt D08 nằm ngoài repository. Không thay runtime source, verifier, manifests,
migration, SQL proposals, env hoặc credential. `Microsoft/` được giữ nguyên.
Không commit/push/merge. Chưa triển khai PC02.2.

# BE04.6 — Nghiệm thu Staging Activation Novel & Chapter

Ngày 29/11/2026. Branch `feature/novel-chapter`, bắt đầu từ `e9c4992`.
**BE04.6 PASS trên novely-staging `bcttdqldlvqtmepxhxwz`, PostgreSQL17.12.**
**BE04.7 Browser Integration chưa triển khai; chưa nghiệm thu toàn bộ BE04.**

Thực hiện theo [proposal](be04-6-novel-chapter-staging-proposal.md) và bốn artifact
đã được người dùng duyệt. Không thay SQL read/write hoặc candidate manifest đã review,
không mở rộng grants để làm test PASS. Chỉ Staging; không kết nối Production, sửa
Next.js/UI, schema nghiệp vụ, trigger hiện có, Vercel hoặc tự commit/push/merge.

## 1. Baseline và delta thực tế

| Gate | Kết quả |
| --- | --- |
| Target/TLS | Session Pooler aws-1-ap-northeast-1.pooler.supabase.com:5432, database postgres, đúng username/ref, CA D:/prod-ca-2021.crt, encrypted/authorized=true |
| PG version | 170012; nghiệm thu LOGIN thực tế PG17, bổ sung cho Local18.3 của BE04.2–5 |
| Catalog trước/sau |21 bảng,70 index,34 FK,14 trigger; definitions/defaults/NOT NULL/FK/index/trigger giữ nguyên |
| Functions |9 function legacy/platform giữ nguyên owner/body/fingerprint/ACL; thêm đúng1 function security đã duyệt |
| Policies |11 baseline BE03 giữ nguyên +30 mới =**41**, exact expressions/roles/commands khớp candidate |
| Quyền cột |60 baseline +74 net-new =**134 column-privilege rows**, không GRANT OPTION |
| Table rights |Chỉ DELETE trên13 bảng đã duyệt, gồm follows baseline +12 net-new; không table-wide SELECT/INSERT/UPDATE, TRUNCATE/REFERENCES/TRIGGER/MAINTAIN |
| Sequence |Không quyền USAGE/SELECT/UPDATE; runtime IDENTITY INSERT vẫn PASS PG17, không xin thêm grants |
| Quyền nguy hiểm |Runtime không INSERT novels trực tiếp, không UPDATE users.role/hash, không ownership/membership/superuser/BYPASSRLS/schema CREATE |
| RLS/default ACL |Giữ toàn bộ RLS/force flags, PUBLIC TEMP/search_path, default ACL và quyền role khác; không đổi event trigger |
| SQL hashes |Read `392a30b473cb90727d68a78fb2a687d69c62e4e137790334eb170c9c192d0191`; write `82d1fc1e8722d6d1c2248247f453486947806de5370ab1126532f7bb7389a672`, UTF8/LF |

Audit chỉ đọc đã đối chiếu receipt BE03, verifier Auth cũ, accepted restore metadata
và SQL hashes trước ghi. Khác biệt catalog PG18 có114 bản ghi NOT NULL contype=n
được phân biệt với PG17: kiểm riêng toàn bộ attnotnull và column definitions, không
bỏ kiểm FK/check/unique. ACL cột rỗng sau REVOKE và NULL được so sánh theo cùng ngữ
nghĩa không có column grant bổ sung; quyền hiệu lực và các grantee khác vẫn kiểm exact.

Project GUC có thể NULL; không dùng riêng GUC làm attestation. TLS client→Pooler
được xác minh certificate/hostname, không dùng pg_stat_ssl của chặng Pooler→Postgres
để hạ gate TLS. Không thay SSL Enforcement.

## 2. Function tạo novel/promotion

`public.novely_be04_create_novel(text,text,text,text,text)`:

- Owner postgres, SECURITY DEFINER, search_path=pg_catalog; definition SHA256 đúng
  candidate đã review, không có khác biệt semantics khi chạy PG17.
- Chỉ nhận title/slug/description/status/cover URL do backend đã chuẩn hóa. Không
  nhận actor, role, password hoặc ID novel cũ. Schema-qualified public.users/novels;
  không dynamic SQL.
- Actor từ context transaction sau session DB; INSERT novel thuộc actor, defaults
  published/counters, chỉ reader→author của chính actor. Metadata/genres/promotion
  ở cùng Prisma transaction, đã chứng minh rollback sau khi cả ba đã ghi.
- Direct EXECUTE ACL đúng owner + novely_auth_staging, runtime không được grant tiếp;
  không PUBLIC/anon/authenticated/service_role/authenticator EXECUTE.
- Kiểm tất cả role có quyền hiệu lực: **supabase_admin vẫn có quyền nền tảng do
  SUPERUSER/authority vốn có**, không phải direct GRANT mới. Không tuyên bố PostgreSQL
  superuser bị chặn bởi REVOKE. Không role ứng dụng thông thường nào có đường EXECUTE khác.

Không thay owner/role flags hoặc quyền Next/PostgREST đang có. Function mới được
harden khỏi named grants do DEFAULT ACL, nhưng không sửa default privileges toàn cục.

## 3. Admission mode riêng

Đã triển khai `supabase-novel-staging` tại
[verify-novel-staging.js](../backend/src/database/verify-novel-staging.js),
[plan](../backend/src/database/staging-novel-plan.json),
[policies](../backend/src/database/staging-novel-policies.json).

Mỗi physical connection kiểm TLS, target/role/PG17, flags/membership/ownership,
timeouts/UTC/search_path, namespace rights, exact21 tables, column/table/sequence
rights,41 policy expressions,10 function fingerprints/owners, platform event binding,
schema/FK/index/trigger hashes, promotion arg names/config/EXECUTE ACL và effective
execution leakage. Public/temp behavior giữ như baseline; không cho temp shadow public.

`verify-auth-staging.js` và `verify-supabase.js` **không sửa**. Verifier Auth cũ đã
được thử negative trên union role và vẫn từ chối privileges mới. Production Foundation
vẫn read-only genres; không có fallback từ mode mới sang Auth/Production hoặc Local.
Prisma chọn verifier mới chỉ cho mode mới, giữ min1 connection cho Staging; không
nới deadline SQL/readiness hoặc maxWait/transaction timeout.

Đã dừng đúng cây Staging được xác minh bằng launcher/parent/PID trước grants:
Express3780; Next10148/19892 và compiler34516. Không kill Node khác. Session runtime
đã idle/drain trước apply. Sau nghiệm thu chỉ khởi động Express mới; Next không restart.

## 4. Storage và env

- Tạo covers public-read, limit**768000 bytes**, allowed MIME image/png/jpeg/webp,
  không thêm anonymous write policy, upsert=false. Anonymous upload thật bị từ chối
  HTTP400; public GET ảnh synthetic trả200 và đúng bytes.
- Upload cover thật, MIME giả được sniff thành PNG, nội dung không phải ảnh bị chặn;
  đúng750KiB được nhận, vượt1 byte bị400, tổng multipart vượt3MiB bị413.
- Old-cover deletion luôn OFF. Avatar bucket/config giữ nguyên; đã regression upload
  avatar/follow/profile bằng union role. Không xóa ảnh người dùng có trước.
- Runtime env ngoài Git `C:\Novely_Backups\novely-staging-runtime.env` đã chuyển sang
  mode mới **sau live PASS/cleanup**, thêm đúng ba biến covers server-only. Giữ nguyên
  AUTH_SECRET, DATABASE_URL/password limited role, avatar config. Không đưa password
  PostgreSQL quản trị hoặc NOVELY_STAGING_DB_PASSWORD vào ứng dụng.
- `C:\Novely_Backups\novely-next-staging.env` không thay đổi, vẫn dùng chung AUTH_SECRET.
  Source credential audit chỉ đọc trong tiến trình audit/fixture, không in/log/Git.

## 5. Nghiệm thu live PG17

[runtime-novel.pg17.mjs](../backend/staging-prep-tests/runtime-novel.pg17.mjs) chạy
HTTP/Prisma bằng LOGIN novely_auth_staging thật; admin chỉ audit/bootstrap/cleanup
synthetic fixture. Không dùng postgres làm runtime HTTP.16 nhóm cuối **PASS16/16**:

| Nhóm | Bằng chứng |
| --- | --- |
| TLS/admission/health |4 physical connection khởi đầu được verify; tổng16 connection admission trong lượt test; health/ready200 |
| BE03 union |Register/login/me, session role DB, profile/avatar, public/owner profile, follow/unfollow và counters |
| Promotion/privacy |Reader tạo novel→author, draft404 public kể cả owner cookie, own/admin200, guest401, forged admin claim403, invalid/expired session401 |
| Chapter read/write |Content UTF8/CRLF, paragraphs, draft privacy, gaps/prev-next, legacy→canonical và canonical→legacy byte-exact |
| Catalog |Đủ raw/detail/Home/genre/list DTO, filters/search, strict ID, q100, không PII hoặc read side effects |
| Publish |Draft/publish/edit/republish, giữ/clear/new published_at, word_count và aggregate parent đúng |
| Atomic create |Lỗi sau promotion + genres rollback cả user role/novel/genres và dọn ảnh mới |
| Cover security |Real upload/public read, size/MIME/multipart, CSRF/mass-assignment, anonymous write denial |
| Concurrency/statistics |4 create đồng thời số35..38 không trùng; stats7 ngày/30 chương, totals/counters chính xác |
| SQL/RLS deny |Direct novel INSERT, role/hash/counter/sequence/schema CREATE bị chặn; foreign update0; legacy content direct write0; wrong child404 |
| Deadlock |Hai transaction runtime PG17 thực sự deadlock: một40P01; statement sau trên transaction đó25P02, rollback/ordered locks đúng |
| Unknown commit |Actual commit và actual rollback được inject quanh transaction thật, đều503 COMMIT_OUTCOME_UNKNOWN, không retry hoặc xóa ảnh có thể đã commit |
| Delete/rollback |Replies3 tầng, likes/counters đúng1 lần, cross-chapter FK23503, lỗi giữa chapter/novel delete khôi phục fingerprint |
| Descendants |Xóa chapter giữ progress row và0.5/scroll42, chỉ null chapter_id; xóa novel sạch descendants, novel khác giữ nguyên fingerprint |
| Last published |Xóa chương published cuối làm parent published=false/count0/last=null |
| Actor context |Mọi socket trong pool trả context NULL/empty sau transactions, không leak actor |

### Ma trận17 endpoint

Tất cả prefix `/api/v1`, PASS bằng runtime thật:

| Method | Endpoint | Kết quả |
| --- | --- | --- |
| GET | `/genres` |PASS |
| GET | `/novels` |PASS |
| GET | `/novels/:idOrSlug` |PASS |
| GET | `/catalog/home` |PASS |
| GET | `/catalog/novels/:idOrSlug` |PASS |
| GET | `/novels/:idOrSlug/chapters` |PASS |
| GET | `/novels/:idOrSlug/chapters/:chapterNumber` |PASS |
| GET | `/writer/novels` |PASS |
| GET | `/writer/novels/:novelId` |PASS |
| GET | `/writer/novels/:novelId/chapters/:chapterId` |PASS |
| GET | `/writer/novels/:novelId/statistics` |PASS |
| POST | `/writer/novels` |PASS201 |
| PUT | `/writer/novels/:novelId` |PASS200 |
| POST | `/writer/novels/:novelId/chapters` |PASS201 |
| PUT | `/writer/novels/:novelId/chapters/:chapterId` |PASS200 |
| DELETE | `/writer/novels/:novelId/chapters/:chapterId` |PASS200 |
| DELETE | `/writer/novels/:novelId` |PASS200 |

Lệnh live đã dùng trong cửa sổ drained, trước env cutover:

```powershell
$env:NOVELY_NOVEL_STAGING_APPROVED='BE046-bcttdqldlvqtmepxhxwz'
node backend/staging-prep-tests/runtime-novel.pg17.mjs
```

Marker được xóa khỏi tiến trình shell sau chạy. Suite không thuộc default test glob;
có guard pre-cutover để không chạy/recover BE03 trên môi trường đã bật mode Novel.
Đây là command bằng chứng, không yêu cầu chạy lại khi ứng dụng đang hoạt động.
Không thêm framework/dependency hoặc runner cloud deploy; orchestration apply dùng
SQL fragments/inverse đã kiểm trong transaction.

Kiểm thử config/admission/Prisma/readiness/server liên quan: **55/55 PASS**, không
skipped, exit0:

```powershell
node --test --test-concurrency=1 backend/staging-prep-tests/novel-admission.test.js backend/staging-prep-tests/admission-mode.test.js backend/tests/database.test.js backend/tests/readiness.test.js backend/tests/server.test.js
```

ESLint trên toàn bộ JS/MJS mới/sửa, Node --check và git diff --check PASS. Không chạy
lại Foundation migration, toàn bộ BE03 Local hoặc browser suites đã nghiệm thu.

## 6. Lỗi đã xử lý, recovery và cleanup

1. Audit sequence ban đầu gặp42809 do planner đánh giá has_sequence_privilege trên
   pg_toast không phải sequence. Transaction apply đã ROLLBACK trước COMMIT, baseline
   BE03 được xác minh. Sửa đúng truy vấn audit/new verifier bằng CASE relkind='S';
   không thay grants hoặc verifier cũ.
2. Lượt live đầu dừng ở assertion search: prefix fixture có `_`, source đã duyệt đổi
   `_` thành space. Giữ assertion1 kết quả, sửa query positive dùng phần nonce không
   wildcard và thêm assertion query underscore trả[]. Không đổi nghiệp vụ/validation.
3. Sau lỗi live đó: dọn3 users/2 objects, fingerprint21 bảng khớp trước test; **đã
   thực sự COMMIT controlled recovery về BE03**, kiểm60 quyền cột/11 policies/9 functions,
   LOGIN Auth PASS và xóa bucket covers do lượt đó tạo sau khi xác minh rỗng.
4. Fresh audit lại, apply cùng SQL/hashes/quyền đã duyệt; không tự nhận baseline mới
   khác semantics. Inverse tiếp tục được diễn tập trong savepoint trước COMMIT.
5. Lượt cuối PASS16 nhóm; dọn4 users/8 object synthetic, genres/novels/chapters và các
   children do test tạo. Fingerprint/số dòng **toàn bộ21 bảng** trở về trước test.
   Covers rỗng, avatar config giữ nguyên. Không DELETE ảnh/row manual có trước, không
   reset identity/sequence; nextval tăng tự nhiên do synthetic INSERT/rollback.

Inverse cụ thể tại
[be04-6-staging-recovery.sql](../database/proposals/be04-6-staging-recovery.sql):
drop đúng30 policies/function mới, revoke đúng74 column grants và12 table DELETE
net-new; giữ11 policies/quyền BE03. Không DROP OWNED, DROP role, revoke rộng hoặc
chỉnh catalog để ép attacl NULL. Raw empty column ACL sau REVOKE có thể là{} thay
NULL; đã kiểm ngữ nghĩa/quyền hiệu lực và các role khác không đổi.

Receipt authoritative cuối ở vùng Git ignore:

- backend/.local/novel-staging/activation.json — enabled=true, PASS, BE04.7 pending.
- final-state.json, before.json, expanded.json, after.json — metadata không credential.
- live-result.json — passed/cleanup=true; enabled=false trong smoke là chủ đích
  trước cutover, không phải trạng thái enablement cuối.
- recovery-live-1.json, environment-cutover.json, runtime-wiring.json,
  server-readiness.json, storage-activation.json, stopped-processes.json.

Diagnostic lỗi cũ không thay receipt cuối; log/env/credential/dữ liệu thật không đưa
vào Git. Report smoke chỉ ghi tên check, HTTP/code/booleans; không dump token/cookie/key.

## 7. Bàn giao và giới hạn

- Express đang chạy mode mới, PID**13520**, `http://localhost:4000`.
  Health/ready/genres đều200 qua getPrisma thật; đọc current_user đúng runtime,
  PG170012, dữ liệu server khớp DB Staging. Ready sau idle vẫn200/min1; cold probe
  đầu503 rồi200 khi admission hoàn tất là readiness đúng, không nới timeout.
- Next localhost3000 tiếp tục dừng. Không triển khai adapter/browser BE04.7 hoặc
  resume website/Vercel. Production Foundation/deployment verification không bị thay.
- Runtime env đã đổi ngoài Git; AUTH_SECRET/password runtime giữ nguyên, không có
  credential PostgreSQL admin trong ứng dụng. Không cần người dùng chạy Terminal
  để hoàn tất BE04.6.
- **Dữ liệu cho BE04.7:** Staging hiện chỉ có1 genre legacy, ID không dương,0 genre
  ID dương. Strict positive validation giữ nguyên; Writer browser cần bootstrap
  fixture genre hợp lệ có cleanup hoặc dataset dùng chung được duyệt riêng. Không
  để lại fixture BE04.6 hoặc cấp INSERT genres cho runtime để che giới hạn này.
- Live negative tests dùng cùng LOGIN hạn chế, admin chỉ fixture/audit.32-bit IDs,
  JWT/cookie/Origin/DTO logic không thay. Chưa nghiệm thu UI/revalidation/browser.

## 8. Danh sách file trong task

12 file thuộc BE04.6:

- backend/src/config/database.js — profile Staging mới, giữ các pin/Production defaults.
- backend/src/database/prisma.js — nhánh verifier mới, prewarm/min giữ theo mode Staging.
- backend/src/database/verify-novel-staging.js.
- backend/src/database/staging-novel-plan.json.
- backend/src/database/staging-novel-policies.json.
- backend/staging-prep-tests/helpers/novel-target.js — target/TLS/read-only receipts.
- backend/staging-prep-tests/novel-admission.test.js.
- backend/staging-prep-tests/runtime-novel.pg17.mjs — opt-in synthetic acceptance/cleanup/recovery.
- database/proposals/be04-6-staging-recovery.sql.
- backend/.env.example — tên biến/mode, không secret.
- backend/README.md — vận hành/gate BE04.7.
- docs/be04-6-novel-chapter-staging-acceptance.md.

Không sửa bốn artifact đề xuất đã duyệt, Auth/Production verifier cũ, Next/src,
dependency, schema/trigger nghiệp vụ. Working tree chưa stage/commit/push; cache
Microsoft/ có sẵn giữ nguyên và không thuộc task.

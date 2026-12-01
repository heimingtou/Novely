# BE05.5 — Staging Activation Library & Reading

Ngày 30/11/2026, branch `feature/library-reading`. **PASS, đã enable Express trên
novely-staging**, không phải Production hoặc browser integration BE05.6.
Đúng security delta/manifest đã review, không đổi SQL/hash/verifier để vượt gate.

## 1. Checkpoint 1 — Preflight PASS

- Project `bcttdqldlvqtmepxhxwz`, database postgres, Session Pooler
  `aws-1-ap-northeast-1.pooler.supabase.com:5432`, PostgreSQL **17.12 /170012**.
- Runtime LOGIN độc lập `novely_auth_staging`; pooler username có project ref.
  TLS client→Pooler encrypted/authorized, CA/hostname verification đầy đủ.
  `supabase.project_ref` phía DB trả NULL; không dùng GUC này làm attestation duy
  nhất. Target còn được pin bằng host/port/username/ref và API Storage Staging.
- DB-hop `pg_stat_ssl=false` không được coi là client TLS thất bại trên Session
  Pooler. Không thay SSL Enforcement, CA hoặc hạ ssl verification.
- `verifyNovelStaging` PASS qua kết nối runtime thật trước mỗi apply. Đối chiếu
  catalog/ACL/RLS/FK/constraints/indexes/triggers/functions, PUBLIC/default ACL,
  membership, event trigger và SQL fingerprints theo baseline đã nghiệm thu.
- Lưu count/hash dữ liệu **21 bảng** bằng REPEATABLE READ READ ONLY, không lưu
  row dữ liệu/credential ra Git. Lưu baseline ACL/policies/functions và inverse
  receipts trước ghi. Không reset sequence để khớp fingerprint.

| Hạng mục | BE04 baseline | Candidate/final |
| --- | --- | --- |
| Bảng public |21|21|
| Policies |41|44|
| Column-privilege rows |134|156|
| Public functions (không chỉ trigger functions) |10|12|
| DELETE table grants |13|13|
| Sequence rights runtime |0|0|

Hai cổng 3000/4000 đã không có listener khi kiểm tra cutover, vì vậy không có
process nào cần kill. Receipt xác nhận hai server Staging đã dừng trước apply;
không dừng các Node khác. Credential ngoài Git từ BE03/BE04 dùng lại được,
không yêu cầu người dùng cung cấp lại hoặc in secret.

## 2. Checkpoint 2 — Transaction delta PASS, đã COMMIT

Áp dụng đúng `database/proposals/be05-library-access.sql`: bỏ5 private policies
cũ, thêm8 own-only CRUD policies; +22 column privilege rows; thêm đúng2 aggregate
functions. Không giữ `be04_read USING(true)`/`be04_progress_null` song song với
own policies. Không thay business DDL/data, role membership/default ACL toàn cục,
không cấp rộng SELECT/table/sequence/user role writes.

Audit account postgres của Supabase không có SET ROLE membership sang runtime.
Không cấp thêm membership để test. Candidate trong transaction được audit bằng
các query metadata/effective privileges nhắm **grantee runtime** dưới account audit;
đây không được gọi là runtime LOGIN. Sau COMMIT, dùng kết nối LOGIN runtime độc
lập và verifier nguyên trạng để xác nhận lại. Cả hai bước PASS.

Fingerprint canonical PG17 khớp hoàn toàn candidate Local PG18:

| Function | SHA256 pg_get_functiondef |
| --- | --- |
| novely_be05_bookshelf_count(integer) | `ae9c2ebf92baed079c05d4a46bed9009464452bd757f0f39b4362993ec33fc17` |
| novely_be05_reader_count(integer) | `3b7b9ec7ec232ad4c2211b87a97ccddca875fbbd142b02f10915cadc55f6da2f` |

Owner postgres, SECURITY DEFINER, search_path=pg_catalog, args chỉ p_novel_id;
qualified queries, chỉ scalar count. Direct EXECUTE chỉ owner/runtime; không
PUBLIC/named default grants hoặc ordinary/API-role execution ngoài phạm vi.
Admission kiểm effective ACL và toàn bộ12 reviewed function fingerprints, gồm
promotion BE04 không đổi. Tables/columns/FK/indexes/triggers/RLS flags giữ baseline.
Candidate 44 policies/156 column rows/13 DELETE rights/zero sequence rights PASS.

## 3. Checkpoint 3 — Live PG17 acceptance PASS

HTTP test servers bind cổng tạm localhost, Prisma dùng **runtime LOGIN hạn chế**
với TLS/admission trên từng physical connection. Admin chỉ audit/fixture/cleanup;
không dùng postgres làm HTTP runtime. Reuse assertion body của suite Local đã
review, không thay bằng các assertion yếu hơn. Chỉ bỏ Local setup và bài inverse
Local khỏi live body; remote recovery được kiểm chứng riêng khi có lỗi.

**12/12 nhóm core PASS** (prefix `be055c0e4ff138f42`, 9 admitted connections trong
lượt core do kết nối idle được mở lại):

1. LOGIN identity/no superuser/no BYPASSRLS; guest401 và Origin bảo vệ mọi
   PUT/PATCH/DELETE.
2. Bookshelf default plan_to_read, NULL legacy không bị suy diễn, PUT idempotent,
   concurrent save, status/filter/search literal/pagination/meta.
3. BE03 register/login/me/profile/follow/unfollow trên union privacy role.
4. Strict IDs, mass assignment, body/query validation, published visibility,
   progress 0–1/scroll bounds và chapter membership.
5. Concurrent first insert và concurrent update cùng token: một200/một409;
   stale409, progress0/1, đọc lùi, history/resume DTO.
6. PostgreSQL `.123456Z` giữ đủ microseconds; `.123000Z` không thể thay thế token.
7. Direct SQL actor A không SELECT/UPDATE/DELETE/INSERT thay B trên personal
   tables; no-context không đọc/sửa/xóa. Context không leak qua connection pool.
   Aggregate đếm đủ2 readers; owner/admin DB được phép, reader bị từ chối.
8. Rollback thật và fault injection acknowledgement loss quanh transaction PG17:
   cả commit thật lẫn rollback thật của bookshelf/progress trả unknown outcome,
   đọc lại xác định đúng trạng thái, không tự retry.
9. Nullable chapter, stale/idempotent delete, clear history độc lập bookshelf,
   unpublish ẩn nhưng giữ data, không tái tạo row bằng token cũ.
10. Writer FK SET NULL(chapter_id) giữ percent/scroll; DELETE novel cascade private
    rows dù own-only SELECT che reader khác; novel khác không bị phá.
11. Reader save và Writer delete concurrent phối hợp locking; không mở foreign
    UPDATE/SELECT để test PASS.
12. Exact effective156 columns/table/sequence rights,8 private policies;
    function owner/settings/body/ACL và negative tampering guards. Các ALTER/GRANT
    negative checks nằm trong transaction ROLLBACK, không tạo quyền commit mới.

**1/1 nhóm regression live bổ sung PASS** (prefix `be055a019acd03b02`,4 admitted
connections): tạo Writer novel bằng reader với cover thật/genre dương, promotion
đọc từ DB, tạo draft→publish/update UTF-8 chapter, public read, sửa metadata,
avatar thật, follow/unfollow, xóa chapter và novel bằng runtime. Health/ready của
test server200. API và Storage đều pin đúng Staging trước upload.

**4/4 tests config/validation/manifest/negative admission guards PASS** bằng
`node --test backend/library-tests/admission.test.js`; không kết nối cloud từ
suite này. Live còn xác nhận old Novel verifier từ chối expanded role đúng thiết
kế; không nới verifier Auth/Novel/Production. Syntax và scoped lint hai scripts
Staging PASS. Không chạy lại Foundation hoặc remote activation BE04 suite.

### Cleanup

- Lượt core cuối:5 users synthetic cùng descendants đã dọn; không tạo Storage
  objects. Lượt regression:2 users,1 cover và1 avatar đã dọn.
- Upload ghi chính xác actor/bucket/UUID key vào ignored receipt trước network
  upload; cleanup chỉ các actor của run, kiểm không còn DB reference trước xóa
  object, public object GET sau xóa không thành công.
- Count/hash cả21 bảng khớp baseline sau từng lượt và tại final audit. Giữ dữ liệu
  manual, genre Staging dùng chung5/6 và các fixture legacy có trước. Không reset
  sequence; gaps từ synthetic IDs được giữ bình thường.

## 4. Recovery đã thực hiện thật và lỗi harness đã sửa

Lượt live đầu PASS11 nhóm nhưng fail ở nhóm metadata: assertion Local dùng Pool
lease `admin.connect()`, trong khi admin Staging là Client đã kết nối. Đây là lỗi
harness, không phải cần mở quyền hoặc đổi fingerprint. Đã dọn đủ5 users của lượt
đầu, fingerprint21 bảng khớp, đóng HTTP/Prisma/runtime pool rồi thực hiện **controlled
recovery về BE04** theo inverse đã review.

Recovery đã xác minh runtime LOGIN cũ và exact41 policies/134 column rows/10
functions/13 DELETE rights; private ACLs, default ACL, functions, triggers/event
binding, membership và fingerprint dữ liệu về baseline. Sequence values không
reset. Không DROP OWNED hoặc revoke rộng. Hai server tiếp tục dừng.

Sửa riêng serialized audit lease trong harness (không sửa proposal/verifier),
audit BE04 lại rồi apply cùng delta và chạy lại core/regression như trên, đều
PASS. Receipts lượt lỗi/recovery nằm trong `attempt-1/`, không được dùng thay
receipt PASS cuối. Tổng mọi lượt đã dọn12 synthetic users; chỉ lượt regression
cuối tạo2 objects. Có proof so baseline audit sau recovery với baseline trước
lượt đầu, không chỉ dựa thông báo success.

Các lỗi chuẩn bị executor cũng đã sửa trước delta: catalog-snapshot chỉ chứa7
trigger functions nên tổng10 functions phải đếm pg_proc riêng; receipt PowerShell
UTF-8 BOM cần strip khi parse. Không đổi số gate hoặc hash để che drift; các lỗi
này xảy ra trước BEGIN ghi security delta.

## 5. Checkpoint 4 — Enablement PASS

Sau core/regression/cleanup, runtime LOGIN admission và final fingerprint audit
đều PASS mới thay **duy nhất** DATABASE_PROFILE trong env ngoài Git thành
`supabase-library-staging`, dùng atomic file replacement. AUTH_SECRET, database
credential, Storage keys và mọi biến còn lại giữ nguyên; không thêm SQL admin
credential vào ứng dụng.

- Express đang chạy: **PID31572**, http://localhost:4000.
- `/api/v1/health`:200; `/api/v1/health/ready`:200 sau admission thật.
- `/api/v1/library/bookshelves` guest:401 (không còn LIBRARY_NOT_ENABLED503).
- `/api/v1/catalog/home`:200, count aggregate path mới hoạt động.
- Next.js localhost3000 **tiếp tục dừng** đến BE05.6. Không bật Vercel.

Runtime env: `C:\Novely_Backups\novely-staging-runtime.env`; không copy credential
vào repo/log. Nếu Express đã dừng, từ root repository:

```powershell
node --env-file=C:/Novely_Backups/novely-staging-runtime.env backend/src/server.js
```

Không khởi chạy thêm instance khi port đang có listener. Không chạy lại apply
script khi env đã ở Library mode; guard pre-cutover sẽ từ chối để tránh accidental
recovery/activation. Không chạy Next trước khi tích hợp BE05.6 được duyệt.

## 6. Artifacts, receipts và giới hạn

Files mới thuộc lượt này:

- `backend/staging-prep-tests/library-activation.mjs`: opt-in preflight/apply,
  grantee audit, independent LOGIN, controlled recovery và env enablement gates.
- `backend/staging-prep-tests/library-live.pg17.mjs`: opt-in live assertions,
  runtime-only HTTP, regression, precise fixture/object cleanup và auto recovery.
- `docs/be05-5-library-reading-staging-acceptance.md`.

Authoritative receipts (đều Git ignored) tại `backend/.local/library-staging/`:
`preflight.json`, `before.json`, `pg17-function-comparison.json`, `delta.json`,
`apply.json`, `expanded.json`, `live.json`, `live-security.json`, `regression.json`,
`final-state.json`, `environment.json`, `enablement.json`, `recovery-proof.json`,
`stopped-servers.json`, `attempt-1/`. Diagnostic preparation failures đã đánh dấu
resolved; receipt enablement cuối mới là trạng thái đang phục vụ.

Chưa commit/push/merge. Cache Microsoft/ có sẵn giữ nguyên. Không sửa Frontend,
lint Library, schema nghiệp vụ, reviewed SQL/policy/function manifests/verifiers,
Production hoặc Vercel; không triển khai BE06. Clear history vẫn không có
tombstone để chống mọi delayed first insert, progress vẫn là của chương,
bookmark/highlight/settings chưa sync cloud. **BE05.5 PASS không đồng nghĩa
BE05.6 browser integration đã PASS.**

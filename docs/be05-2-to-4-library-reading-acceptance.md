# BE05.2–BE05.4 — Library & Reading Local acceptance

Ngày 30/11/2026, branch `feature/library-reading`. **PASS trong phạm vi Local và
chuẩn bị activation đã duyệt.** Không kích hoạt Staging, không đọc credential
cloud, không kết nối Production, không sửa Frontend hoặc lint Library.

## 1. Kết quả thực tế

| Gate | Kết quả | Bằng chứng |
| --- | --- | --- |
| BE05.2 Library APIs | PASS | 5 routes bookshelf, DTO/meta/search/filter, NULL/default, idempotency, concurrent save, ownership/Origin, mass assignment/rollback |
| BE05.3 Reading APIs | PASS | 5 routes history/progress; CAS thật, concurrent create/update, microseconds, đọc lùi, bounds/null/deletion/clear, unknown commit |
| BE05.4 privacy/BE04 compatibility | PASS Local | LOGIN NOSUPERUSER/NOBYPASSRLS; SQL actor A không đọc/update/delete/insert thay B; no-context không đọc/update/delete; actor không leak qua pool |
| Exact candidate ACL | PASS Local | 156 column-privilege rows, table DELETE union giữ nguyên13, không broad table rights/sequence rights; 8 personal policies thay hẳn5 cũ |
| Narrow functions | PASS Local | Hai functions owner postgres, SECURITY DEFINER, search_path=pg_catalog, qualified queries, exact definition hashes, chỉ owner/runtime EXECUTE; named default grant pg_monitor bị loại trên objects mới |
| Security tampering | PASS Local | Verifier aggregate từ chối PUBLIC EXECUTE, SECURITY INVOKER hoặc search_path khác; kiểm tra effective EXECUTE của các role khác |
| FK và cleanup | PASS Local | Writer xóa chapter tự SET NULL chapter_id của reader khác, giữ percent/scroll; xóa novel cascade personal rows; novel khác còn nguyên; Writer/Reader concurrent delete không mở SELECT/UPDATE chéo user |
| Recovery | PASS Local | Exact inverse restore cả policies và column ACL về BE04, xóa đúng2 functions mới, hàng personal không đổi |
| Regression BE03–BE04 | PASS 97/97 | Auth, User read/write, Novel/Chapter/catalog/storage/transaction/security Local hiện có; thêm union-role register/login/me/profile/follow trong suite mới |
| BE05 + admission compatibility | PASS 23/23 | 14 HTTP/SQL Local tests (tính cả parent suite), 4 Library config/manifest/admission tests, 5 Auth/Novel admission compatibility tests; 0 skip/fail |
| Syntax/lint/diff | PASS | node --check trên JS thay đổi; scoped ESLint và git diff --check. Full-src lint Library không chạy/sửa trong lượt này |

Hai lệnh test chính đã chạy:

```powershell
node --test --test-concurrency=1 backend/library-tests/*.test.js backend/staging-prep-tests/novel-admission.test.js backend/staging-prep-tests/admission-mode.test.js
node --test --test-concurrency=1 backend/novel-tests/*.test.js backend/auth-tests/*.test.js backend/user-tests/*.test.js
```

Test mới dùng PostgreSQL **18.3 Local**, 21 bảng metadata clone từ target
`127.0.0.1:5432/novely_restore_test` đã guard; database/role disposable riêng cho
mỗi suite, runtime đăng nhập độc lập bằng mật khẩu ngẫu nhiên chỉ trong memory.
Admin chỉ copy metadata/fixture/security proposal/audit/cleanup; HTTP chạy bằng
Prisma qua LOGIN giới hạn. Mọi fixture synthetic, không copy dữ liệu nguồn.
Helper cuối suite drop đúng database/role tạm và kiểm schema nguồn không đổi.
Không lấy các bài BE03 cũ dùng owner làm bằng chứng RLS; bằng chứng RLS là suite
BE05 LOGIN mới và regression HTTP trên union role.

**Giới hạn:** đây chưa phải PG17 Staging acceptance. Profile remote vẫn pin PG17;
canonical function/policy fingerprints lấy từ engine Local và phải đối chiếu lại
PG17 trước cloud enablement, dừng nếu lệch, không tự sửa manifest cho PASS. Không
có browser/frontend integration BE05 trong lượt này. Không gọi toàn BE05 hoàn tất.

## 2. Source API và hành vi

[Hợp đồng](be05-1-library-reading-contract.md) được giữ: 10 routes `/api/v1`:

| Method/path | Hành vi |
| --- | --- |
| GET /library/bookshelves | page/limit/q/status, deterministic updated_at DESC/novel_id DESC, meta exact |
| GET /library/bookshelves/:novelId | saved/item, absent false/null |
| PUT /library/bookshelves/:novelId | create default plan_to_read; omitted status trên row cũ giữ nguyên kể cả NULL |
| PATCH /library/bookshelves/:novelId | explicit enum/null, absent404, không tự tạo |
| DELETE /library/bookshelves/:novelId | idempotent, không xóa progress |
| GET /reading/history | last_read_at DESC/novel_id DESC, paging/filter published |
| DELETE /reading/history | clear actor history, trả deletedCount, không bỏ lưu/đụng annotations |
| GET /reading/progress/:novelId | DTO hoặc null; không ghi last_read_at |
| PUT /reading/progress/:novelId | chapterId/progress/scrollPosition/expectedVersion, CAS |
| DELETE /reading/progress/:novelId | version conditional; absent idempotent, stale409 |

Router/service/repository/validation trong `backend/src/modules/library/`.
Routes chỉ nhận actor từ BE03 session đã verify và DB; mỗi transaction đặt actor
LOCAL và kiểm tra lại row actor. PATCH/PUT/DELETE đều checked Origin và auth;
no-store/Vary Cookie. JSON strict, không nhận userId/role/client clock; DELETE
không-body từ chối mass assignment. Novel/chapter phải published và đúng membership;
owner/admin không được dùng Library đọc draft. IDs strict positive int32, không
nhận legacy âm; row legacy trong own list không bị rewrite/migrate.

Repository tham khảo `bookshelf.repository.js` cũ giữ nguyên, không mount thành
API thứ hai. Repository mới dùng explicit projections/parameterized Prisma raw
SQL cho paging/atomic operations và token chính xác; không SELECT passwordHash
hoặc private profile. DTO NovelSummary/LibrarySavedItem/HistoryItem/ProgressDTO
theo hợp đồng; author chỉ ID/username, cover fallback và href canonical. SavedAt/
updatedAt dates ISO, status NULL nguyên nghĩa unknown. Progress là chương, REAL
có precision của PostgreSQL, không hứa decimal equality tùy ý hoặc % toàn truyện.

Unpublish ẩn item khỏi GET/list nhưng giữ row; chapter bị xóa có chapterId=null,
canResume=false, resumeHref=null, percent/scroll DB cũ giữ nguyên. Ghi chapterId
null chỉ nhận progress=0/scroll=0. Không import demo/localStorage, không sync
bookmark/highlight/settings, không triển khai likes/comments/reviews BE06.

API mặc định fail closed `503 LIBRARY_NOT_ENABLED` ở các mode cũ. Chỉ bật nhánh
Library khi mode `supabase-library-staging` hoặc Local transition opt-in
`LOCAL_LIBRARY_PRIVACY=approved-local` sau khi security SQL đã được kiểm chứng.
Không thay backend/.env hoặc env ngoài Git. Các API BE03–04 cũ vẫn chạy mode cũ.

## 3. Transaction, CAS và các lỗi đã sửa trong quá trình kiểm chứng

- Serialize thao tác cùng actor bằng row lock users sau khi đặt context. Progress
  có row lock riêng; null expectedVersion chỉ cho insert khi chưa có row. Hai
  first inserts/updates cùng version trả đúng một200/một409, không retry.
- Version lấy `to_char(... AT TIME ZONE 'UTC', ...US...)` từ PostgreSQL, đủ6 chữ
  số. Không đi qua JS Date. Fixture `.123456Z` đọc lại nguyên vẹn; `.123000Z` bị
  reject409. Update last_read_at dùng max(clock_timestamp, old+1 microsecond),
  còn progress **không** dùng MAX: đọc lùi về chương trước và progress0 PASS.
  FK SET NULL giữ last_read_at/version cũ theo schema; token là revision của
  Reading writes, không phải mọi thay đổi vật lý. Callback gửi chapter đã bị xóa
  bị membership check404, không ghi lại chapter mồ côi.
- Reader không thể SELECT FOR UPDATE/SHARE novel người khác vì UPDATE RLS của
  BE04. Không mở policy để khắc phục: Reader/Writer dùng cùng transaction advisory
  key `(505,novelId)` trước parent access/write; actor/progress vẫn row-locked.
  Writer thêm đúng một advisory lock sau kiểm ownership, trước novel row lock.
  Shared protocol đã test race Reader save/Writer delete thật; FK vẫn cưỡng chế
  quan hệ. Lock là transaction-scoped, không để session lock trong pool.
- Trigger timestamp của bookshelves làm no-op UPDATE đổi updated_at: PUT dùng
  ON CONFLICT UPDATE **chỉ khi explicit status khác**, PATCH check tồn tại rồi
  update khi distinct. Repeat save giữ savedAt/updatedAt và không reset NULL.
- Callback hoàn tất nhưng commit acknowledgement không rõ =>503
  COMMIT_OUTCOME_UNKNOWN. Test inject cả commit thật và rollback thật cho
  bookshelf và progress; không retry, client phải GET lại. Lỗi giữa transaction
  rollback thật, không trả success hay bù trừ bằng workflow khác.
- Clear history hủy các hàng đã có trong transaction; stale token không được
  đổi thành insert mới. Không có tombstone/epoch nên **không bảo đảm** ngăn mọi
  delayed first insert expectedVersion=null từ thiết bị khác sau clear.

## 4. Privacy và tương thích BE04

Proposal `database/proposals/be05-library-access.sql` thay5 policies private cũ
bằng8 policies own-only (SELECT/INSERT/UPDATE/DELETE cho mỗi bảng); không OR thêm
own policy vào `be04_read USING(true)`. Bỏ `be04_progress_null` và descendant
DELETE private tables. RLS theo row không cô lập từng cột, nên không giữ nhánh
UPDATE-null cũ khi cấp thêm percent/scroll. No actor => không nhìn thấy personal rows.

Hai aggregates mới không nhận actor/role/client data:

- `novely_be05_bookshelf_count(integer)` chỉ trả count cho novel public.
- `novely_be05_reader_count(integer)` đọc actor context và users.role từ DB,
  kiểm author/admin, chỉ trả count; non-owner/no context SQL42501.

Owner postgres, search_path pg_catalog, qualified tables; không expose user IDs,
progress, scalar arbitrary SQL. Revoke cả PUBLIC và named DEFAULT ACL grantees
trên đúng hai functions mới, không sửa global defaults/quyền object cũ. Test giả
lập default grant pg_monitor và scan effective privileges, không chỉ nhìn proacl.
RLS context tin cậy do backend đặt: credential runtime không được đưa cho browser
hoặc người dùng cuối; direct-SQL tests cố định context actor A, không tuyên bố
GUC là identity không thể đổi bởi người đã nắm credential backend.

BE04 read repositories dùng aggregates chỉ khi config Library privacy enabled;
mode Novel cũ vẫn dùng count path đã nghiệm thu. Writer statistics đặt actor LOCAL
trong transaction của aggregate. Writer removeChapterRows bỏ UPDATE progress
của reader khác, dựa FK SET NULL(chapter_id); removeNovel bỏ conditional DELETE
bookshelves/progress bị SELECT own RLS che, dựa FK cascade. Đã test trên LOGIN
giới hạn, giữ percent/scroll và novel khác. Không mở SELECT cross-user hoặc nâng
runtime role để làm deletion/statistics PASS.

## 5. Admission và bàn giao

`verify-library-staging.js` là nhánh riêng, không sửa Auth/Novel/Production verifier.
Pin profile/project/host/role/PG17/TLS; giữ exact catalog hashes (business DDL,
indexes/FK/triggers/RLS flags), PUBLIC TEMP/search_path/event binding/function
fingerprints, no owner/membership/superuser/BYPASSRLS. Check column/table/sequence
rights, full44 policies,12 public functions và ACL/effective execution cho cả
promotion BE04 và hai aggregates. SQL apply/recovery và baseline SQL có SHA256
trong manifest; mismatch fail closed. Không bật Library env trên Staging trước
activation. Chi tiết apply/recovery: [BE05.5 proposal](be05-5-library-reading-staging-proposal.md).

Files thuộc lượt này:

- backend/src/modules/library/library.validation.js, library.repository.js,
  library.service.js, library.routes.js (repository tham khảo cũ không đổi).
- backend/src/routes.js; backend/src/config/database.js, env.js;
  backend/src/database/prisma.js; backend/.env.example (chỉ biến/comment mới).
- backend/src/database/verify-library-staging.js, staging-library-plan.json,
  staging-library-policies.json.
- backend/src/modules/novels/novels.repository.js, novels.routes.js,
  writer.repository.js, writer.routes.js, writer-read.service.js,
  writer-write.repository.js — thay đổi tối thiểu ở count/lock/FK cleanup.
- backend/novel-tests/helpers/local.js (opt-in privacy trên fixture HTTP server);
  backend/library-tests/library.test.js, admission.test.js.
- database/proposals/be05-library-access.sql, be05-library-recovery.sql.
- docs/be05-2-to-4-library-reading-acceptance.md,
  docs/be05-5-library-reading-staging-proposal.md.

Receipt metadata không credential ở `backend/.local/library/local-security.json`,
ignored. Không giữ fixture/role/database test. `Microsoft/` có sẵn không thuộc
task. Không thêm dependency/runner/schema nghiệp vụ; không commit/push/merge.
Không còn blocker Local trong phạm vi này. PG17/cloud activation, quyền apply và
Frontend integration là gate các lượt tiếp theo, không được gộp vào PASS Local.

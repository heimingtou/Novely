# BE04.2–BE04.5 — Nghiệm thu Novel & Chapter Local

Ngày 29/11/2026, branch `feature/novel-chapter`, bắt đầu từ HEAD `8fad0d0`.
**BE04.2–BE04.5 PASS Local. BE04.6 Staging activation và BE04.7 Browser integration
chưa thực hiện, còn hai gate nghiệm thu riêng.** Không coi toàn bộ BE04 hoàn tất.

Theo [hợp đồng BE04.1](be04-1-novel-chapter-contract.md) và quyết định đã duyệt:
17 endpoint, hai catalog aggregates, strict int32, q100, deterministic ties, genre
duplicate rejection, intent enum/request limits. Reader được tạo truyện và chuyển
thành author atomic, own/admin từ DB, không bỏ promotion hoặc cấp UPDATE(role) rộng.

## 1. Kết quả theo checkpoint

| Checkpoint | Kết quả thực tế | Bằng chứng |
| --- | --- | --- |
| BE04.2 Public Catalog | PASS, final9/9 kể cả Home pool300/section15 bổ sung ở final review | [catalog.test.js](../backend/novel-tests/catalog.test.js) |
| BE04.3 Chapter & Writer Read | PASS6/6 | [read.test.js](../backend/novel-tests/read.test.js) |
| BE04.4 Novel Write & Covers | PASS10/10 | [novel-write.test.js](../backend/novel-tests/novel-write.test.js) |
| BE04.5 Chapter Write & Delete | PASS16/16: save/delete8, integrity8 | [chapter-write](../backend/novel-tests/chapter-write.test.js), [integrity](../backend/novel-tests/write-integrity.test.js) |
| Final review bổ sung | PASS6/6: Storage/parser5, proposal receipt1 | [storage/parser](../backend/novel-tests/storage-parser.test.js), [proposal](../backend/novel-tests/proposal.test.js) |
| Tổng BE04 Local cuối | **47/47 PASS, FAIL0, skipped0** | npm run test:novels |
| Regression BE03 + Foundation liên quan | **143/143 PASS, FAIL0, skipped0** | Command ở mục3 |
| ESLint, syntax, diff whitespace | PASS | Phạm vi file BE04 và file dùng chung thay đổi |

Số test theo Node test runner **có tính parent test**, không phải47 assertion hay47
endpoint. Các checkpoint đã được chạy tuần tự và PASS trước khi chuyển checkpoint;
final review đọc lại code/contract, thêm security/boundary gates rồi chạy suite tổng.
Không sửa assertion để bỏ qua lỗi hoặc xóa test. Không chạy toàn bộ Foundation,
transition migration hoặc browser/remote suites không liên quan.

## 2. Môi trường và ma trận17 API

**Local thực tế: PostgreSQL18.3 (server_version_num180003)** tại target Local đã
guard. Không gọi kết quả này là runtime PG17 PASS. Staging PG17 phải nghiệm thu
riêng ở BE04.6; chưa có kết nối cloud trong lượt này.

Helper [novel Local](../backend/novel-tests/helpers/local.js) mở rộng opt-in
[limitedLocal](../backend/integration-prep-tests/helpers/limited-local.js): chỉ đọc
DDL/constraints/trigger definitions từ `127.0.0.1:5432/novely_restore_test`, clone
**đủ21 bảng** vào database disposable mới. Không copy dữ liệu, migrate lại source,
reset database hoặc sequence source. Full FK transition, legacy count_like/content,
14 trigger và function bodies được giữ. Non-constraint performance indexes không
được clone đầy đủ; đây là nghiệm thu chức năng/quyền, không benchmark hiệu năng.

Fixture/admin bootstrap chỉ ở database disposable; HTTP/Prisma chạy bằng LOGIN
riêng NOSUPERUSER/NOBYPASSRLS/NOINHERIT, không membership/ownership;21 bảng FORCE RLS
trong test. Candidate security SQL được apply chính xác trong Local test, không
thay business DDL/trigger. Database/role được drop trong finally, source metadata
fingerprint được đối chiếu trước/sau. BE03 regression tái dùng fixture/cleanup Local
hiện có; không sửa bộ test cũ để làm PASS.

Prefix tất cả endpoint là `/api/v1`, response `{data,meta?}` / `{error:{code,message}}`.

| # | Endpoint | Kết quả Local / hành vi chính |
| --- | --- | --- |
| 1 | GET `/genres` | PASS, genre_id/name/slug, name asc |
| 2 | GET `/novels` | PASS, published-only, exact total/page, clamp1..100, q/status/genre/sort/ties |
| 3 | GET `/novels/:idOrSlug` | PASS, PublicNovel legacy, public author projection, no PII |
| 4 | GET `/catalog/home` | PASS,7 seeded sections, pool300/section15, ratings/bookshelf/views đúng nguồn |
| 5 | GET `/catalog/novels/:idOrSlug` | PASS, NovelDetail, rating/summaries/dates/fallback |
| 6 | GET `/novels/:idOrSlug/chapters` | PASS, published summaries đầy đủ, không content/draft |
| 7 | GET `/novels/:idOrSlug/chapters/:chapterNumber` | PASS, content Unicode, string paragraphs, prev/next qua khoảng trống |
| 8 | GET `/writer/novels` | PASS, chỉ actor kể cả admin, WriterNovelCard, mọi chapter status |
| 9 | GET `/writer/novels/:novelId` | PASS, own/admin, draft, WriterNovelDetail |
| 10 | GET `/writer/novels/:novelId/chapters/:chapterId` | PASS, own/admin và đúng novel/chapter pair |
| 11 | GET `/writer/novels/:novelId/statistics` | PASS,7 ngày UTC/30 published chapters, legacy votes, no GET writes |
| 12 | POST `/writer/novels` | PASS201, metadata/genres/promotion atomic, cover required |
| 13 | PUT `/writer/novels/:novelId` | PASS200, full metadata update, genres atomic, preserve cover khi không gửi file |
| 14 | POST `/writer/novels/:novelId/chapters` | PASS201, draft/publish, MAX+1 serialized |
| 15 | PUT `/writer/novels/:novelId/chapters/:chapterId` | PASS200, status/content/word_count/published_at + refresh atomic |
| 16 | DELETE `/writer/novels/:novelId/chapters/:chapterId` | PASS, child-first/replies/likes/progress NULL + refresh |
| 17 | DELETE `/writer/novels/:novelId` | PASS, atomic descendants, không ảnh hưởng truyện/user khác |

Implementation: [public routes](../backend/src/modules/novels/novels.routes.js),
[public service](../backend/src/modules/novels/novels.service.js),
[public repository](../backend/src/modules/novels/novels.repository.js),
[writer routes](../backend/src/modules/novels/writer.routes.js),
[read service](../backend/src/modules/novels/writer-read.service.js),
[write service](../backend/src/modules/novels/writer-write.service.js),
[write repository](../backend/src/modules/novels/writer-write.repository.js).

Dùng Prisma transaction/client với parameterized raw SQL cho DTO/aggregates và
legacy physical fields không được Prisma transition model biểu diễn. Tên bảng/sort
fragment chỉ từ whitelist trong source, mọi HTTP input là bind parameter; không
interpolate input vào SQL hoặc lấy nguyên raw record. Không sửa Prisma schema.
Runtime Novel/Chapter nhắm **schema transition21 bảng**, không phải baseline19 bảng.

## 3. Lệnh và kết quả kiểm thử

Từ root repository:

```powershell
npm.cmd run test:novels --prefix backend
```

Final:47 tests,47 pass,0 fail,0 skipped, exit0. Đã chạy riêng catalog → read → novel
write → chapter write/integrity theo checkpoint trước suite tổng; command script
chỉ dùng Node test runner hiện có, không thêm framework/runner/dependency.

Regression có phạm vi theo shared app/router/config/helper/transaction/serialization:

```powershell
node --test --test-concurrency=1 backend/auth-tests/*.test.js backend/user-tests/*.test.js backend/integration-prep-tests/*.test.js backend/tests/app.test.js backend/tests/env.test.js backend/tests/repository-transaction.test.js backend/tests/serialization.test.js backend/tests/database-errors.test.js backend/tests/readiness.test.js backend/tests/server.test.js
```

143 tests,143 pass,0 fail,0 skipped, exit0. Có warning MODULE_TYPELESS_PACKAGE_JSON
từ import Next token module trong test tương thích cũ; không sửa package Frontend
để xóa warning. Owner-based BE03 tests tự ghi rõ không chứng minh runtime rights;
quyền BE04 được chứng minh riêng bằng LOGIN hạn chế và FORCE RLS ở suite BE04.

```powershell
node node_modules/eslint/bin/eslint.js backend/src/modules/novels backend/novel-tests backend/src/app.js backend/src/routes.js backend/src/config/env.js backend/integration-prep-tests/helpers/limited-local.js
git diff --check
```

ESLint exit0, không warning lint. Node --check trên JavaScript mới/thay đổi PASS.
Git có warning LF→CRLF theo cấu hình sẵn có; không có whitespace error. Các file
untracked mới cũng được kiểm riêng vì git diff --check không tự bao gồm chúng.

## 4. Các rủi ro đã kiểm và sửa

- IDOR/role escalation: JWT giả role admin không vượt role DB, guest/bad/expired/
  duplicate cookie không vào Writer; child ID truyện khác404, foreign actor403,
  admin DB có quyền như source. Body không sửa author/role/counters/slug/object URL.
- CSRF/parser: Origin thiếu/lạ bị chặn, native bounded multipart3MiB, cover750KiB,
  JSON512KiB riêng cho chapter để nhận50000 UTF-16 units; global100KB của Auth giữ
  nguyên. Chunked over-limit, invalid UTF8/JSON/multipart, duplicate/mass-assignment,
  MIME mismatch/magic bytes và content encoding đều có negative tests.
- Phát hiện regex charset đơn giản sẽ từ chối `charset="UTF-8"` hợp lệ: thay bằng
  MIMEType native Node, có test positive quoted UTF8 và negative latin1/gzip.
- Promotion hẹp: final review nhận ra xmin không phân biệt INSERT mới với UPDATE
  row cũ. Đã thay bằng function tự INSERT novel và promote reader→author trong cùng
  lời gọi, không nhận actor/role/ID novel cũ. Runtime không có direct INSERT novels
  hoặc UPDATE(role); function thiếu actor bị42501. Lỗi sau ghi genres rollback
  novel/genres/role và dọn đúng ảnh mới. Tests fault-injection chuyển tới sau INSERT
  genres, giữ nguyên kiểm tra rollback cả ba, không nới assertion.
- Final ACL review phát hiện revoke PUBLIC đơn thuần chưa loại named grants từ
  Supabase DEFAULT ACL: candidate revoke mọi non-owner EXECUTE trên function mới
  rồi grant runtime, test giả lập named grant pg_monitor trong database disposable.
  Không thay global/default ACL.30 new policies +134 column-privilege rows khớp
  manifest cuối; đã bỏ INSERT policy/grants novels sau khi gộp vào function hẹp.
- Candidate receipt dùng đủ baseline BE03 SELECT novels/reviews, không chỉ quyền
  read tối thiểu của Novel; đã kiểm register/me/User read/profile update/follow
  trên chính union role mới.11 policies baseline +30 mới =41, không làm mất quyền BE03.
- FK/delete review bổ sung SELECT chapter_id cho progress predicate và SELECT policy
  novel_likes để child-first delete không dựa vô tình vào cascade. Không cấp UPDATE
  text/rating/comment nghiệp vụ hoặc xóa rows novel khác.
- Content ghi một lần vào chapters.content; invoker trigger sinh/update legacy row.
  Đã kiểm cả chiều legacy→canonical bằng synthetic admin fixture, byte UTF8/CRLF/
  Unicode không đổi, timestamp đổi, trigger definitions nguyên vẹn. Không dual-write.
- Counters: comments/replies/likes qua trigger đúng1 lần, metadata/genres/promotion/
  chapter content/refresh/delete trong cùng transaction; cố tình lỗi giữa workflow
  chứng minh fingerprint dữ liệu các bảng liên quan khôi phục đầy đủ.
- Concurrency: cùng novel lock trước MAX+1,4 create đồng thời không trùng số, metadata
  update/cover không ghi đè ảnh đã commit bằng snapshot cũ. Delete không renumber.
  PostgreSQL deadlock thật trả40P01 và transaction sau đó25P02; Prisma-path fault
  cũng trả409 một lần, không tiếp tục statement hoặc retry transaction đã abort.
- Unknown outcome: actual commit và actual rollback đều được inject quanh transaction
  thật; create chapter/novel/delete trả503 COMMIT_OUTCOME_UNKNOWN, không gọi lại
  mutation, không xóa ảnh có thể đã commit. Cover upload dùng HTTP intercept, không
  có real Supabase upload/delete. Old-cover deletion luôn OFF, external/foreign/
  malformed key không được cleanup.
- Lỗi setup đầu tiên do relative path proposal sai đã sửa. Fixture word-count ban
  đầu có5 từ trong khi case đặt mục tiêu7; sửa fixture thành7 từ rõ ràng, giữ nguyên
  expected7 và thuật toán tương thích source, không nới assertion để làm PASS.

## 5. Giới hạn và gate chưa nghiệm thu

- Không thay Production/Staging, không mở DB/storage cloud, không apply grants,
  không sửa source Next/UI/dependency Frontend, Vercel, schema nghiệp vụ/trigger.
- Local18.3 không thay thế PG17 Staging về RLS/locks/IDENTITY/function deparse/TLS.
  Candidate function fingerprint/admission union phải được review và xác minh lại
  với baseline cloud tươi trước apply. Local clone không có Supabase platform event
  trigger; preserve/fingerprint event trigger là gate BE04.6, không claim đã test Local.
- Hiện mode `supabase-auth-staging` và Production Foundation guards **không thay đổi**.
  Role Staging hiện có chưa được cấp quyền BE04; không dùng kết quả health/ready BE03
  để kết luận17 API đã dùng được trên cloud. Mode proposal mới chưa implement.
- Chưa có bucket covers/config được cấp trên cloud. Thiếu cấu hình adapter trả503;
  Production origin bị chặn. UUID orphan có thể tồn tại khi upload/commit chưa rõ;
  giữ ảnh để đối soát, không thêm cleanup worker hoặc xóa ảnh cũ khi legacy còn ghi.
- Không có API sync progress/library/likes/comments/reviews, series/paywall, ranking
  tuần/tháng hoặc chức năng BE05/BE06. GET không ghi view/progress/statistics rows.
- Chưa chuyển Novel/Chapter server adapters Next sang Express, chưa browser test/
  Frontend build cho BE04. Chưa khởi động server bàn giao mới; test HTTP servers đã
  đóng. Các tiến trình môi trường khác không bị stop/restart trong lượt này.
- Trước BE04.6 cần review proposal/inverse ACL từ baseline tươi; trước BE04.7 cần
  duyệt adapter scope. Không có blocker Local còn lại; không yêu cầu credential
  cloud mới hoặc người dùng chạy Terminal để hoàn thành chặng Local này.

## 6. File thay đổi và proposal tiếp theo

Backend shared/config/docs (7 file):

- backend/src/app.js — route-specific parser bypass sau Auth, inject cover adapter.
- backend/src/routes.js — mount17 routes qua public và Writer routers.
- backend/src/config/env.js — covers server-only env riêng, không đổi DB admission.
- backend/integration-prep-tests/helpers/limited-local.js — opt-in full21-table clone,
  default BE03 giữ nguyên.
- backend/package.json — thêm test:novels, không đổi dependency/package lock.
- backend/.env.example — chỉ tên biến và placeholder covers, không env thật.
- backend/README.md — cách chạy/giới hạn Local và gate Staging.

Module mới backend/src/modules/novels/ (12 file):

- novel-input.js, novel-presenters.js, novel-write-input.js, cover-storage.js.
- novels.repository.js, novels.service.js, novels.routes.js.
- writer.repository.js, writer-read.service.js, writer-write.repository.js,
  writer-write.service.js, writer.routes.js.

Test mới backend/novel-tests/ (9 file):

- catalog.test.js, read.test.js, novel-write.test.js, chapter-write.test.js.
- write-integrity.test.js, storage-parser.test.js, proposal.test.js.
- helpers/local.js, helpers/faults.js.

Proposal/tài liệu mới (6 file):

- database/proposals/be04-6-novel-read-access.sql.
- database/proposals/be04-6-novel-write-access.sql.
- database/proposals/be04-6-admission-delta.json.
- database/proposals/be04-6-covers-plan.json.
- [BE04.6 proposal](be04-6-novel-chapter-staging-proposal.md).
- docs/be04-2-to-5-novel-chapter-acceptance.md (báo cáo này).

Working tree34 file thuộc task, cache `Microsoft/` untracked có sẵn giữ nguyên và
không thuộc phạm vi. Chưa stage/commit/push/merge/tạo branch. Đã rà credential/env/
log/cache và file ngoài phạm vi: không đưa credential thật hoặc dữ liệu restore
vào artifact BE04. Không thay AGENTS.md hoặc src Next. Những giới hạn cloud/browser
trên vẫn giữ nguyên sau nghiệm thu Local.

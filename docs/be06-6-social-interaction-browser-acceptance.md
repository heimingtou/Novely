# BE06.6 — Social & Interaction Frontend Integration and Browser Acceptance

Ngày 01/12/2026, branch `feature/social-interaction`.
**PASS các gate BE06.6: production build, scoped regression, browser Staging và cleanup.**
Social & Interaction đạt nghiệm thu kỹ thuật trong phạm vi BE06 đã duyệt.

## Phạm vi tích hợp

Đã đọc AGENTS, contract BE06.1, Local acceptance BE06.2–4 và Staging acceptance
BE06.5d. Đọc guide Server Actions/use-server của Next16.4.6 đang cài trước khi sửa.
Không thay Backend, SQL access/recovery, schema/grants, pool/admission, dependency,
CSS/layout/routing, Forum hoặc Production/Vercel. Không chạy lại activation hoặc
Backend live suites đã nghiệm thu. Chưa commit/push/merge.

- `src/server/services/social.js`: server-only adapter, fixed operation/path
  allowlist, numeric IDs và comment decimal-string IDs; whitelist body, Unicode
  plaintext validation. Dùng `backend-auth-user.js` nguyên trạng: allowlisted
  Staging transport, cookie/Origin/no-store và không retry.
- `src/app/social/actions.js`: public reads không forward cookie; own-state và
  mutations kiểm session DB qua DAL, so sánh expected account trước gọi Express.
  Comparator không phải actor, không truyền userId/role làm authorization.
  Guest view chỉ khi session hiện tại cũng guest; thay account trả ACCOUNT_CHANGED.
- `src/lib/social-model.mjs`, `src/components/social/useSocialScope.js`: generation
  boundary cho account/target, synchronous pending lock và loại response cũ khi
  unmount/account broadcast. Không cache private data giữa accounts.
- `SocialLike.jsx`: PUT/DELETE desired state cho novel/chapter, own-state riêng,
  guest yêu cầu đăng nhập, pending/double-submit guard. Khi chưa rõ kết quả thì GET
  lại count/own-state, không replay mutation.
- `NovelSocial.jsx`: nút tim giữ vị trí statistics; reviews dưới danh sách chương,
  public list/pagination/summary, own create/update/delete và self-review control.
  Đồng bộ summary statistics sau mutation bằng public summary event. Backend vẫn
  quyết định permission/unique review; Home/Profile giữ DTO và đường đọc hiện có.
- `ReaderDiscussion.jsx`: một nút chapter like thay3 reactions; comments/replies,
  edit/delete owner, admin soft-delete, không cho author moderation mặc định.
  Tombstone không render content/identity đã xóa. Mọi node mở được direct replies,
  kể cả active reply count0 có tombstone dẫn tới legacy replies sâu hơn. Reply mới
  chỉ vào active root. Comment ID luôn string, không ép Number.
- `ChapterView.jsx`: chỉ mount tại reader published, sau RAF thấy nội dung chapter
  thật. Ref guard qua effect replay/rerender và account refresh; key theo route,
  nằm ngoài account reader subtree. Một POST best-effort mỗi mount generation,
  không từ SSR/metadata/prefetch/detail/progress/Writer preview, không retry.
- `ReadingPage.jsx`: truyền numeric chapterId vào Discussion, thêm view component
  và marker nội dung, bỏ discussion storageKey. Các keys bookmark/clippings/
  progress/settings BE05 không đổi. Không đọc/import/xóa localStorage reactions
  hoặc comments v1; Forum storage không thay.
- `src/app/novels/[id]/page.js`: thay statistics bằng client Social statistics và
  thêm reviews. Numeric novelId và author ID lấy từ public Backend DTO thực.
  NovelActions Library/Share giữ nguyên.
- `src/lib/i18n/messages.mjs`: nhãn Social tiếng Anh theo translator hiện có;
  Vietnamese source labels, theme và reader-panel styling giữ nguyên.

## Mapping17 APIs

Base `/api/v1`; request BFF chỉ gọi Express, không browser→Supabase.

| Backend endpoint | Adapter operation | UI |
| --- | --- | --- |
| GET /novels/:id/likes | novelCount | Detail tim/count public |
| GET /novels/:id/likes/me | novelOwn | Detail own state |
| PUT /novels/:id/likes/me | novelLike | Like desired state |
| DELETE /novels/:id/likes/me | novelUnlike | Unlike desired state |
| GET /chapters/:id/likes | chapterCount | Reader count public |
| GET /chapters/:id/likes/me | chapterOwn | Reader own state |
| PUT /chapters/:id/likes/me | chapterLike | Reader like |
| DELETE /chapters/:id/likes/me | chapterUnlike | Reader unlike |
| GET /chapters/:id/comments | comments | Root/direct replies, page/limit20 |
| POST /chapters/:id/comments | createComment | Root/reply, plaintext<=1500 code points |
| PATCH /comments/:id | editComment | Own edit |
| DELETE /comments/:id | deleteComment | Own/admin soft-delete |
| GET /novels/:id/reviews | reviews | Public items/summary/pagination |
| GET /novels/:id/reviews/me | ownReview | Own form state/null |
| PUT /novels/:id/reviews/me | saveReview | Rating1–5, optional plaintext<=3000 code points |
| DELETE /novels/:id/reviews/me | deleteReview | Own review deletion |
| POST /chapters/:id/views | view | Client reader mount, guest/session |

Input/comment/review text là React text nodes, không HTML execution. Backend errors
được trả envelope an toàn; lỗi bất ngờ không lộ SQL/message nội bộ. Không đổi
demographics hoặc diễn giải views thành unique readers.

## Kiểm thử

- Scoped unit/regression **47/47 PASS**, không skip: Social actions17 mappings,
  public-cookie omission/actor whitelist, current-account comparator, Unicode và
  BigInt boundaries, pending/invalidation/unknown-result guard; actual BFF Origin,
  no-store/cookie/no-retry; Auth, Library/Reading, Writer adapter và i18n liên quan.
- Full-src ESLint **0 errors,2 warnings có sẵn** tại Library121/193 (`<img>`).
  Không disable rule hoặc sửa Library ngoài scope. Scoped new tests lint PASS.
- Next production build PASS bằng đúng env Staging. Launcher nạp env trong tiến
  trình, bỏ launcher execArgv để Next worker không nhận `--env-file`/`--e` trong
  NODE_OPTIONS. Không đổi env/config/dependency để vượt build.
- `git diff --check` PASS.
- Browser production/Staging **11/11 nhóm PASS**, không skip; receipt cuối
  `passed=true`, `cleanup=true`. Không dùng Local mocks thay live browser evidence.

| Browser gate | Kết quả thực tế |
| --- | --- |
| Target/session/runtime | PASS: pin đúng env Social Staging, full read-only metadata audit và5 existing runtime LOGIN, register/session thật |
| Guest/view semantics | PASS: public likes/comments/reviews, guest login prompt; detail/SSR/prefetch không ghi view; reader mount+navigation+reload tăng đúng event, đổi reader setting không tăng; comments/reactions v1 không import/xóa |
| Likes | PASS: novel/chapter PUT/DELETE, nhiều accounts, count/own-state, reload persistence |
| Comments | PASS: create/edit/delete/reply, safe plaintext script text, owner/admin controls, author không moderation; tombstone không identity/content, giữ reply; BigInt>2^53 và legacy deep replies |
| Reviews | PASS: create/update/delete own, unique1 row/user/novel, average/count statistics đồng bộ, self-review403 và Profile tab Hội thoại đọc DTO đúng |
| Fault/pending | PASS: double click chỉ1 like POST; cho mutation commit qua route.fetch rồi mất acknowledgement ở browser; GET reconcile đúng; comment POST chỉ1, row public xuất hiện và form vẫn blocked, không replay |
| Account switching | PASS: logout/login trên cùng browser, own-state/form reset; replay captured action của account cũ trả ACCOUNT_CHANGED, SQL xác minh không like nhầm account mới |
| Pagination | PASS:21 reviews,25 root comments gồm tombstones; trang2 lấy đủ remaining rows, không truncate first page |
| BE03–BE05 regression | PASS: registration/login/logout, Profile reviews; Writer tạo novel/cover/chapter qua UI, reader→author; bookshelf/reload, progress FK IDs thật, resume/history, Writer statistics và7 Home sections |
| Responsive/i18n/theme | PASS: desktop/light, mobile390×844; English/Vietnamese, thực sự mở menu language và toggle light/dark; không horizontal overflow trên các trang test |
| Cleanup/security | PASS:24 synthetic users và descendants,1 cover object; fingerprints21/21 MATCH và full Social security metadata không đổi |

Network fault ở đây là mất acknowledgement BFF→browser sau HTTP mutation thật,
không phải tamper COMMIT của PostgreSQL hoặc thay quyền platform. Unit evidence
cho generation/pending/unknown failures được tách khỏi browser evidence. Không
chạy lại activation/live Backend suite hoặc toàn Foundation.

Các lỗi đã xử lý: refresh toàn thread từng làm đóng reply vừa gửi; chuyển sang
refresh dữ liệu giữ node state và mở thread sau reply. Count active replies không
đủ để quyết định có legacy descendants nên vẫn cho mở node count0. Sửa encoding
các nhãn mới từ launcher PowerShell, bổ sung regression dịch Unicode. Bootstrap
BigInt synthetic dùng OVERRIDING SYSTEM VALUE cho GENERATED ALWAYS identity,
không đổi schema/sequence. Test Profile mở đúng tab Hội thoại trước assert review.
UI readiness dùng bounded30s có request timing diagnostics do client Server Actions
dispatch tuần tự; không thay timeout Backend hay assertion HTTP/data/permission.

## Staging, cleanup và bàn giao

Pin ref `bcttdqldlvqtmepxhxwz`, runtime `novely_auth_staging`, PG17 Session Pooler,
TLS CA/hostname verification; mode **supabase-social-staging**. Hai env ngoài Git
`C:/Novely_Backups/novely-staging-runtime.env` và `novely-next-staging.env` không
đổi, giữ AUTH_SECRET. Next/Express không nhận admin credential. Browser harness chỉ
dùng admin riêng cho audit/fixture bootstrap/cleanup; mọi request ứng dụng qua HTTP
runtime hiện có, không mở runtime pool thứ2 khi Express giữ5 LOGIN.

Harness `tests/browser-social-staging.mjs` tái sử dụng Playwright và fixture/cleanup
patterns BE04/BE05. Helper Social mới pin mode mới, không nới helper/verifier cũ.
Prefix ngẫu nhiên mỗi lượt. Synthetic admin role chỉ gán cho user fixture để test
moderation, không thay runtime role/platform permissions. Cleanup theo prefix,
email marker, IDs/ownership và Storage actor directories; không đụng manual data,
genres5/6, reset sequence hoặc recalc counters toàn bảng.

Receipts/screenshots/logs ignored tại `backend/.local/social-browser/`, giữ các
attempt trước; không đưa env, credential hoặc row data thật vào Git. Lượt preflight
đầu không tạo fixture, setup audit thiếu session settings đã sửa trước khi tiếp tục.
Các lượt chạy tới fixtures đều cleanup và so count/hash21 bảng + full Social security
metadata. Lượt cuối prefix `be066b46e061bd4`: **24 users/descendants,1 cover** đã dọn;
fingerprints **21/21 MATCH**, full Social admission/metadata snapshot MATCH.
Mode/baseline quyền vẫn21 tables/44 policies/156 column rights/16 functions/
13 DELETE grants/0 sequence rights; không thay security delta BE06.5d.

Final health receipt: Next **PID3872**, Express **PID26268**, cả
<http://localhost:3000>, `/api/v1/health` và `/api/v1/health/ready` tại
<http://localhost:4000> đều **200**. Năm catalog reads đồng thời đều200; audit chỉ
đọc thấy đúng5 runtime connections. Hai server được giữ chạy cho manual test.

Files mới ngoài source adapters/components đã liệt kê:
`tests/social-client.test.mjs`, `tests/social-actions.test.mjs`,
`tests/browser-social-staging.mjs`, `tests/helpers/social-staging-env.mjs` và tài
liệu này. Tổng16 files trong scope (11 source,4 tests/helper,1 report).
Git safety scan đối chiếu giá trị credential trong bộ nhớ: **0 credential values
trong task files**; receipts ignored; không Backend/database source diff.
`Microsoft/` untracked có sẵn giữ ngoài scope. Chưa commit/push/merge.

Manual checklist sau bàn giao:

1. Mở <http://localhost:3000>; guest xem count/reviews, mở chương và comments.
2. Đăng nhập account Staging; like/unlike và reload; Library/Share vẫn dùng được.
3. Tạo/sửa/xóa comment, root reply và mở các thread; thử account khác và admin.
4. Review1–5 sao, optional content, update/delete và theo dõi summary phía trên.
5. Chuyển account, kiểm own like/review/form reset; legacy storage không nhập vào DB.
6. Reader/navigation/reload, Library/resume; đổi English/Vietnamese, dark/light và
   mobile. Reload có thể tính thêm view, không phải unique reader metric.

Giới hạn: view/comment POST không có DB idempotency receipt; page/network interruption
có thể mất acknowledgement. Không replay; uncertain comment form giữ blocked tới
reload/cancel thích hợp và GET reconcile. Edits last committed value wins theo
contract, không thêm CAS hoặc realtime sync Social. Không hứa exactly-once view,
offline delivery hoặc chống spam. Không triển khai BE07/BE08.
Transport vẫn pin Staging theo Foundation; Production rollout cần phạm vi cấu
hình/deployment riêng, không nằm trong nghiệm thu này. Timing samples của harness
bao cả đọc Flight stream/queue ở browser, không dùng để suy ra Prisma acquisition
hoặc thay timeout pool. Không mở rộng thành nghiệm thu hiệu năng/tải.

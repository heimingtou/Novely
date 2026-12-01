# BE05.6 — Library & Reading Frontend Integration

Ngày 30/11/2026; branch `feature/library-reading`. Đối chiếu hợp đồng BE05.1,
nghiệm thu BE05.2–BE05.4 và activation BE05.5. Không chạy lại activation, không
thay backend/schema/grants/manifests/admission, dependency, CSS/layout/routing,
Production hoặc Vercel. Chưa stage/commit/push/merge.

**BE05.6 đạt nghiệm thu kỹ thuật:** các gate trong phạm vi đều PASS; hai server
Staging tiếp tục chạy để kiểm thử thủ công. Giới hạn được ghi bên dưới.

## A — Lint Library

Tách bước sửa lint trước khi đổi nguồn dữ liệu: artifact review
[`be05-6-library-lint-only.patch`](be05-6-library-lint-only.patch) là diff của
checkpoint A so với source đầu lượt, **không áp patch này lên source cuối lượt**.
Library dùng external store `useLocalStorageState` hiện có và `useSiteTheme`,
không dùng effect để đồng bộ setState tức thời, không disable rule hoặc hẹn giờ
để né lint. Bước A vẫn giữ demo cũ để kiểm chứng độc lập; bước B mới bỏ demo.

Production browser checkpoint A: normal/malformed/blocked Storage **3/3 PASS**,
theme đổi đúng, không pageerror hoặc hydration mismatch. Browser source cuối
lượt cũng kiểm riêng ba tình huống này: **3/3 PASS**, hai tab đều rỗng, không tự
seed demo. Full-src ESLint **0 errors, 2 warnings** `@next/next/no-img-element`
tại hai ảnh card Library được giữ nguyên. Lỗi set-state-in-effect đã hết.

## B — Library và transport

- `src/server/services/library.js` gọi đúng **10 API** qua transport
  `backend-auth-user.js` hiện có: session cookie thật, Origin allowlist cho
  mutation, no-store, không retry. Không có đường ghi Supabase legacy song song.
- `src/app/library/actions.js` xác minh session/DB user hiện tại trước khi gọi
  API; account ID từ client chỉ là điều kiện chống stale request. Mismatch trả
  `409 ACCOUNT_CHANGED`, actor thực tế vẫn từ cookie Express. Không forward
  actor/client role hoặc dùng cache dùng chung cho dữ liệu cá nhân.
- Library account lấy DB bookshelves/history; guest dùng namespace v2 riêng.
  Không đọc/import `novely_reading_history`, `novely_bookmarks` hoặc reader v1
  vào account. Empty DB giữ rỗng qua reload; bỏ nút khôi phục demo, giữ vị trí
  nút hiện hữu để dẫn khám phá truyện.
- List adapter duyệt mọi trang, limit100, dedupe novel ID; browser kiểm **102**
  bookshelf, tìm mục ngoài trang đầu. Client search title/author giữ giao diện
  cũ; canonical detail `/novels/<slug>`, resume `/novels/<slug>/chapters/<number>`.
- Save/remove là API idempotent, reload giữ trạng thái. Nút đợi initial GET
  trước khi cho toggle để tránh read cũ ghi đè kết quả mutation. Lỗi mạng
  mutation hiển thị lỗi và chỉ GET đối chiếu, không replay.
- New save mặc định `plan_to_read`; **NULL legacy không bị đổi/coalesce**.
  Action PATCH status và filter `readingStatus` đã nối/test. UI cũ không có
  control đổi/lọc trạng thái đọc; không thêm tab/select mới trong lượt này.
  NULL giữ trong model và biểu diễn `data-reading-status="unknown"` trên card.

## C — Reading

- Reader nhận numeric novel/chapter IDs từ public DTO; slug/number chỉ dùng
  route. Server adapter bổ sung map chapter number → ID cho local clippings.
- GET tiến độ hoàn tất trước khôi phục; đợi fonts/layout rồi scroll tới pixel
  server. Không dùng local position thay server-null cho account, không ghi 0
  do hydration. Hash paragraph do người dùng chọn vẫn ưu tiên.
- Đo paragraph fraction/chapter progress 0–1 và scrollY pixel thật. Network
  debounce1000ms sau local measurement debounce250ms, một mutation đang chạy
  mỗi novel trong tab, chỉ giữ phép đo mới nhất chờ sau flight. Chỉ queue cloud
  sau tương tác đọc thật và restore barrier; không MAX(progress).
- Giữ nguyên version string 6 chữ số microsecond, không parse Date/round-trip
  qua millisecond. 409 hoặc 503 unknown: bỏ queue, pause, GET đối chiếu một lần,
  không tự ghi đè/replay; người dùng reload để tiếp tục.
- Clear/delete history độc lập bookshelf; broadcast pause queue cùng browser,
  clear position đúng namespace. Chapter bị xóa: không resume link stale,
  history vẫn còn và dẫn chi tiết truyện, chapter number hiển thị chưa xác định.
- pagehide/visibility flush best-effort; không bảo đảm offline, đóng tab hoặc
  in-flight request luôn hoàn tất. Không coi clear-history là tombstone chống
  mọi delayed first insert từ thiết bị khác.

## D — Account isolation

`novely:v2:guest:novel:<novelId>` hoặc
`novely:v2:user:<userId>:novel:<novelId>` dùng nhất quán cho position,
last-position, bookmark đoạn và annotations/clippings; chapter key là numeric ID.
Settings giữ `novely:v1:settings` chung thiết bị. Không quét/xóa dữ liệu account
khác, không tự chuyển dữ liệu v1/demo chưa xác định chủ sở hữu.

Các component được key theo account/novel/chapter; unmount/đổi account hủy queue,
invalidate generation, bỏ response cũ. Broadcast account-change dừng controller
trước khi refresh layout hoàn tất. In-flight request có thể đã commit cho actor
cũ; không tuyên bố hủy được commit. Session comparator ở action chặn request
nhắm A nhưng đến server dưới cookie B. Không sửa ReaderDiscussion/Forum hoặc
key Discussion cũ; các chức năng đó vẫn ngoài BE05.

## E — Kiểm thử thực tế

Môi trường: Next **production build** trên localhost3000, Express localhost4000,
mode `supabase-library-staging`, PG17 Session Pooler TLS verify-full tương đương
CA/hostname verification, runtime `novely_auth_staging`, project duy nhất
`bcttdqldlvqtmepxhxwz`. Helper browser pin URL/ref/mode/host từ cấu hình hiện có,
kiểm shared AUTH_SECRET mà không in secret. Không dùng admin làm runtime HTTP;
admin chỉ bootstrap metadata fixture và cleanup chính xác.

| Gate | Kết quả |
| --- | --- |
| Unit/scoped regression Auth/BFF/Writer/catalog/reader/i18n/library actions/coordinator | **39/39 PASS** |
| Lint-only checkpoint A: hydration/theme/normal/malformed/blocked Storage | **3/3 PASS** |
| Source cuối: guest Library hydration/theme/empty/malformed/blocked Storage | **3/3 PASS** |
| Browser Library & Reading live Staging | **10/10 nhóm PASS**, gồm cleanup |
| Browser regression BE03/BE04 | **12/12 nhóm PASS**, gồm cleanup |
| Next `build --webpack` | **PASS** trên source cuối |
| Full-src và scoped tests ESLint | **PASS: 0 errors, 2 warnings** ảnh Library |
| `git diff --check` | **PASS** |

Browser Library kiểm register/login/logout; guest local; account empty/no import;
save/remove/reload; NULL/default; 102 bookshelf/search; hydration không ghi zero;
autosave thật; hai contexts cùng account restore và CAS conflict không replay;
đọc lùi; bookmark/highlight/clippings cách ly qua đổi account trên cùng browser;
replay Server Action A dưới cookie B bị ACCOUNT_CHANGED; clear/delete/reload;
Writer delete chapter làm FK NULL; resume fallback; statistics ownership và
Homepage đủ bảy sections. Không có pageerror/hydration mismatch.

Lỗi phát hiện và sửa: browser đầu tiên dùng selector chưa dịch VI (chỉ sửa
test); browser sau đó phát hiện nút Đọc tiếp Library dùng detailHref. Đã sửa
resumeHref có fallback detail khi chapter mất và chạy lại suite đầy đủ PASS.
Rà soát thêm initial bookshelf GET race và Server Action network rejection:
đợi GET trước toggle, xử lý rejection an toàn ở remove/clear, không retry.

Fault 503 unknown-commit/coalescing/cancel-generation kiểm bằng coordinator
thực tế với transport giả lập; **không giả vờ đã gây unknown commit trên cloud**.
DB atomic/CAS/security tests thuộc BE05.5 giữ nghiệm thu trước; không chạy lại
activation hoặc nới backend assertion để browser PASS.

## Fixture và cleanup

Library suite PASS prefix `be0566035618029`: hai users synthetic, một truyện
Writer với hai chương dài, 101 metadata novels để vượt page limit, bookshelves/
progress riêng, một cover synthetic. Đã dọn **2 users/1 object** và toàn bộ
descendants; count/hash **21 bảng khớp baseline**. Không reset sequence.
Hai lượt trước dừng vì selector/link cũng cleanup/hash PASS trước chạy lại.

Regression BE03/BE04 prefix `be0473e8751b125`: **12/12 PASS**, đã dọn thêm
**2 users/4 objects** cover/avatar và descendants. Hash toàn bộ 21 bảng khớp
baseline, gồm genre 5/6 và dữ liệu manual. Profile/avatar, follow/unfollow,
login/logout/cookie, Writer CRUD/ownership/genre/cover, reader reload mới và
Homepage statistics đều PASS trên role union Library hiện tại.

Giữ nguyên mọi dữ liệu manual và genres **5/6** dùng chung, không tạo/đổi genre.
Receipts/log/screenshot chỉ ở ignored `backend/.local/library-browser/` và
`backend/.local/browser-novel/`; không chứa credential trong tài liệu/Git.

## File thay đổi

- Library: `src/app/library/page.js`, thêm `actions.js`, `useLibrary.js`;
  thêm `src/server/services/library.js`.
- Reader/data: `src/components/reader/ReadingPage.jsx`, `useReaderStorage.js`,
  `ReaderClippings.jsx`; thêm `src/lib/reading-sync.mjs`, `reading-client.js`.
- Detail/resume: `src/components/novel-detail/NovelActions.jsx`, `ResumeReading.jsx`;
  `src/app/novels/[id]/page.js`, `src/app/novels/[id]/chapters/[chapterNumber]/page.js`;
  `src/server/services/catalog.js` chỉ thêm numeric IDs/map, không đổi public DTO.
- `src/lib/i18n/messages.mjs`: dịch các thông báo BE05 bổ sung, giữ cơ chế i18n.
- Tests: thêm `tests/reading-sync.test.mjs`, `library-actions.test.mjs`,
  `browser-library-reading-staging.mjs`, `browser-library-storage.mjs`,
  `helpers/library-staging-env.mjs`; cập nhật mock raw IDs trong
  `tests/writer-service.test.mjs`; browser BE04 chỉ chuyển helper/pin Library mode,
  giữ assertions nghiệp vụ hiện có.
- Hai artifacts docs BE05.6: báo cáo này và patch checkpoint A.
- `Microsoft/` untracked có trước, không đọc/sửa/stage trong task.

## Giới hạn và bàn giao

- Bookmark/highlight/clippings vẫn local, không đồng bộ cloud hoặc import v1;
  settings dùng chung thiết bị. Không triển khai BE06.
- Reading status API đã tích hợp nhưng không tạo UI control mới. Pagination
  thu thập mọi trang không phải snapshot atomic nếu dữ liệu đổi giữa các trang.
- Pixel restore có thể chênh khi viewport/font/nội dung chương thay đổi; token
  CAS không bị làm tròn. Chưa có offline queue hoặc tombstone clear-history.
- Hai cảnh báo ảnh Library giữ nguyên, không coi là lint errors.

Kiểm thử thủ công: mở `http://localhost:3000`, đăng ký tài khoản Staging riêng,
lưu truyện rồi xem Library/reload; đọc và cuộn, quay detail để đọc tiếp. Mở browser
khác cùng account để kiểm đồng bộ/conflict; reload sau thông báo conflict. Đổi
account để kiểm Library và annotations riêng. Các account automated đã bị dọn.

Khởi động lại từ root nếu cần (không ghi đè env Production):

```powershell
node --env-file=C:/Novely_Backups/novely-staging-runtime.env backend/src/server.js
node backend/scripts/next-staging.cjs start --hostname localhost --port 3000
```

Giữ nguyên hai env ngoài Git, AUTH_SECRET và mode Library; Next launcher đọc
`C:/Novely_Backups/novely-next-staging.env`. Kiểm tra cuối: homepage/Library3000,
Express health/ready4000 đều **HTTP200**. Next production PID **12936**, Express
PID **31572**, giữ chạy. Receipt `backend/.local/library-browser/final-health.json`.
PID chỉ là trạng thái lúc bàn giao, phải xác minh command line trước khi dừng.

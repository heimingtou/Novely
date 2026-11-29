# BE04.7 — Browser Integration Novel & Chapter

Ngày 29/11/2026. Branch `feature/novel-chapter`, base `03b73b5` (BE04.6).

**Tích hợp và browser smoke Staging: PASS. Chưa chốt nghiệm thu kỹ thuật BE04
tổng thể:** lint toàn bộ `src` còn lỗi Library ngoài phạm vi. Người dùng đã xác
nhận giữ nguyên Library và ghi rõ blocker; không tự mở BE05 hoặc sửa component.

## 1. Phạm vi và kết quả các gate

| Gate | Kết quả | Dẫn chứng |
| --- | --- | --- |
| Target Next/Express/DB/Storage | PASS | Chỉ `bcttdqldlvqtmepxhxwz`; shared AUTH_SECRET; `supabase-novel-staging`; client TLS verify-full/CA hiện có; LOGIN runtime đã được BE04.6 admission |
| Tích hợp đủ 17 API | PASS | 7 public + 4 Writer reads + 6 Writer mutations; actual adapter/transport tests và browser Staging |
| Browser Chrome thật, bản Next build tối ưu | PASS 11/11 nhóm | `tests/browser-novel-chapter-staging.mjs`, receipt ignored `backend/.local/browser-novel/result.json`: passed=true, cleanup=true |
| Regression liên quan | PASS 47/47 | 12 adapter/action tests + 2 Auth/BFF + 10 reader + 7 writer model + 1 statistics + 15 deadlock helper; không chạy activation suite BE04.6 |
| Build Next 16.4.6 | PASS | Launcher Staging, `build --webpack`; các route dữ liệu động |
| Lint file thay đổi | PASS | 7 adapter/action files và 2 test files; 0 errors/warnings |
| Lint toàn bộ `src` | **FAIL — blocker có sẵn** | `src/app/library/page.js:109`, `react-hooks/set-state-in-effect`; thêm 2 warning `no-img-element` tại dòng 247/319. Đối chiếu HEAD xác nhận code lỗi đã tồn tại; file không sửa |
| Cleanup và bảo toàn dữ liệu | PASS | Cuối smoke xóa 2 synthetic users, truyện/chương liên quan và 4 objects (3 covers, 1 avatar); count/hash toàn bộ 21 bảng khớp baseline sau seed genre |
| Git/secrets | PASS trong phạm vi task | Không stage/commit/push; không đổi dependency/lockfile; không có giá trị credential từ 3 env Staging trong source/test thay đổi; receipts/log/image/env ở ngoài Git |

Lệnh regression đã chạy (chỉ Local, không cần credential cloud):

```powershell
node --test tests/writer-service.test.mjs tests/auth-user-integration.test.mjs tests/reader-model.test.mjs tests/writer-model.test.mjs tests/writer-statistics.test.mjs tests/retry-deadlock.test.mjs
```

Sau hardening ID cuối, đã chạy lại riêng 12 adapter/action tests, PASS; các nhóm
còn lại không thay đổi. Không chạy lại Foundation hoặc remote activation suite.

## 2. Adapter và hợp đồng

- `novels.js`: GET `/novels`, `/novels/:idOrSlug`; giữ `{items,total}`, raw DTO,
  `NOVEL_STATUSES`, range `from..to` inclusive. Chuyển range sang page/limit ≤100,
  hỗ trợ range lệch trang/nhiều trang, lấy total thật từ envelope meta.
- `chapters.js`: GET `/novels/:idOrSlug/chapters` và
  `/novels/:idOrSlug/chapters/:chapterNumber`; summary/content/prev-next giữ DTO.
- `genres.js`: GET `/genres`; Writer genre options dùng cùng public adapter.
- `catalog.js`: GET `/catalog/home`, `/catalog/novels/:idOrSlug`; genre page vẫn
  nhận slug hoặc tên tiếng Việt; search vẫn map Card DTO. Reader giữ paragraphs
  `{id:"p1",text}` và chapter summaries của UI; REST paragraphs vẫn là string[].
  Missing/invalid public detail trả null để page giữ notFound; lỗi DB không bị
  biến thành dữ liệu rỗng. React cache chỉ memo trong request, không lưu private data.
- `writer.js`: GET list/detail/chapter/statistics và POST/PUT/DELETE novel/chapter
  theo hợp đồng BE04.1. Giữ mọi export/signature, kể cả `user` argument, `slugify`
  và `COVER_MAX_BYTES`; actor/role từ session/database Express, không gửi user
  argument làm authority. `createNovel`/`saveChapter` trả ID; update/delete vẫn
  trả undefined. Multipart chỉ title/description/status/repeated genre/cover;
  JSON chapter chỉ title/content/intent.
- `backend-auth-user.js`: tái sử dụng transport BE03, thêm tùy chọn `withMeta`
  mặc định false. Auth/User giữ nguyên response/cookie behavior. Public reads
  luôn `session:false`; Writer dùng cookie thật và checked Origin với allowlist.
  Tất cả fetch no-store; không retry mutation, kể cả conflict, timeout, response
  mất hoặc COMMIT_OUTCOME_UNKNOWN. Không tự bù trừ bằng ghi legacy.
- `Writer/actions.js`: giữ validation/thông báo thành công, redirect và các
  revalidation cũ; thêm page `/novels/[id]/chapters/[chapterNumber]` để reader
  được invalidation. Chặn optional ID lỗi trước khi chọn create/update; không
  log raw error object. Không thay cookie, session, component hoặc routing.

Rà soát source: năm Novel/Chapter/Genre/Catalog/Writer services không còn
`createAdminClient`, `.from(...)`, upload/remove ảnh hoặc PostgREST retries.
Các wrapper API Next hiện có dùng các service đã chuyển, không thêm route mới.
`src/app/api/health/route.js` vẫn là health Supabase read-only có sẵn, không phải
đường ghi nghiệp vụ. `isUploadedFile` trong Writer Action chỉ kiểm tra file;
không gọi Storage legacy. Chưa đụng các module tương tác/localStorage BE05/BE06.

## 3. Browser smoke thực tế

Không mock API/DB/Storage trong smoke này; Chrome headless vào localhost, Next
Server Actions gọi Express thật và runtime LOGIN giới hạn trên Staging PG17.
Admin chỉ bootstrap genre, đọc audit/counters và dọn fixture; không dùng làm
HTTP runtime. Hai env ứng dụng được giữ nguyên; không đưa SQL admin credential
vào ứng dụng.

1. Xác minh env/project/session secret, pin Storage avatars/covers, TLS và
   website/health/ready 200.
2. Đăng ký reader bằng UI, redirect Writer, cookie HttpOnly/Lax TTL 1 ngày;
   tạo truyện có bìa thật/genre dương, DB role chuyển author, draft không public.
3. Sửa title/description/status, thay thể loại và bìa thật; đọc lại đúng metadata,
   genre IDs và URL Storage đúng Staging/actor.
4. Tạo chương draft, kiểm public 404; publish bằng editor, thêm chương published;
   kiểm UTF-8, word_count, summaries, published và prev/next DTO.
5. Home đủ 7 section và toàn bộ card href/order khớp API DTO (mood theo thuật
   toán hiện có); search, genre page, 4 sorts, status/genre/q/pagination;
   Next wrappers giữ raw DTO/meta và lỗi 400. Detail/list chapters/reader,
   bấm chương sau/trước thật, paragraph IDs giữ đúng.
6. Sửa chương đã publish; reload trang đọc ở browser context khác trên bản build
   tối ưu nhận nội dung mới. SQL read-only xác nhận `chapters.content` bằng
   `chapter_contents.content`, word_count/count_chapter/published đúng.
   Writer statistics UI và API khớp 2 chương.
7. Truyện draft khác không xuất hiện trên public detail/search; guest redirect;
   tài khoản khác nhận notFound ở Writer detail, thông báo ownership ở editor,
   HTTP 403 khi đọc/xóa; guest Writer API 401, Origin giả bị 403.
8. Regression BE03 bằng UI: profile/bio/avatar thật, reload giữ dữ liệu, URL ảnh
   Staging và public GET 200; follow/reload/unfollow, guest không có nút sửa hoặc
   email private; wrapper PublicUserLegacy giữ user_id.
9. Xóa chương qua confirm UI; xóa truyện qua dashboard UI; kiểm descendants và
   canonical/legacy content bị xóa, truyện draft còn lại không bị ảnh hưởng.
10. Logout xóa cookie; login sai giữ thông báo Việt; login đúng rememberMe có
    TTL 30 ngày, role author đọc từ DB. Không có browser JavaScript error.
11. Cleanup đúng hai users của run, không thuộc tập user tồn tại trước run;
    dọn child-first, xác minh toàn bộ 21 bảng count/hash khớp trước run.
    List/delete/check-empty Storage chỉ actor prefix mới và UUID filenames.

Receipt cuối: prefix `be047dad1fe4e93`, 11 checks PASS, 2 users và 4 objects đã dọn.
Chỉ receipt cuối là kết quả nghiệm thu browser. Diagnostic các lần thử trước
ở `backend/.local/browser-novel/attempt-*.json`, không đưa vào Git.

## 4. Hardening và sửa test trong lượt này

- Chặn dot segments/ID không hợp lệ trước khi tạo URL Writer: tránh URL parser
  biến chapter ID `..` thành đường DELETE novel. Chặn cả 0/NaN-like input,
  số ngoài int32, không để ID lỗi thành thao tác create. Unit tests xác nhận
  dừng trước fetch; không thử exploit lên dữ liệu có sẵn.
- Public locators/chapter numbers được kiểm tra trước khi ghép URL; giữ xử lý
  missing/invalid của page/API.
- Bổ sung reader revalidation; browser context khác xác nhận reload fresh.
- Bộ `writer-service.test.mjs` cũ giả lập PostgREST statement IO không còn là
  boundary của service. Thay bằng test import adapter/transport thật: exact
  methods/paths, DTO/returns, whitelist, real session, public no-cookie,
  CSRF, ID, error và không retry/compensate. Backend transaction/deadlock/trigger
  đã nghiệm thu BE04.6, không chạy lại hoặc sửa assertion của activation suite.
  Deadlock helper unit tests hiện có vẫn giữ nguyên và PASS.
- Harness browser được sửa theo DOM/hành vi thật: đợi pathname Writer thay vì
  khớp nhầm `?next=/Writer`; chọn textarea/card href/alert nghiệp vụ chính xác,
  tránh Next route announcer; expected content giữ CRLF do browser multipart
  serialize, không đổi normalization ứng dụng. Search fixture dùng prefix chữ/số
  để giữ nguyên wildcard sanitation hiện tại. Không đổi validation để test PASS.
- Lần smoke đầu có register còn đang xử lý khi harness kết thúc do điều kiện
  đợi sai: đã xác minh và xóa đúng synthetic user ID17 với username/email của run.
  Các lần sau cleanup tự động PASS, count/hash 21 bảng khớp; không còn fixture
  riêng của các run thất bại. Không reset sequences; ID gaps là bình thường.

## 5. Genre Staging dùng chung, giữ lại sau nghiệm thu

Đã bootstrap idempotent qua admin TLS đúng Staging bằng INSERT không chỉ định
ID, `ON CONFLICT(slug) DO NOTHING`, kiểm tra tên/slug và ID dương trước COMMIT.
Không đổi/xóa genre cũ, reset sequence hay cấp INSERT genres cho runtime.

| ID | Tên | Slug |
| --- | --- | --- |
| 5 | [STAGING] Novely Fantasy | staging-novely-fantasy |
| 6 | [STAGING] Novely Adventure | staging-novely-adventure |

Hai genre này là dữ liệu synthetic dùng lâu dài cho manual testing, không phải
thể loại nghiệp vụ Production. Genre legacy có ID không dương vẫn giữ nguyên;
khi thử Writer chọn một trong hai genre `[STAGING]`, không nới validation.

Cleanup tương lai chỉ khi được duyệt riêng: kiểm tra đúng project/TLS, đọc
`novel_genres` cho IDs 5/6; chỉ DELETE từng genre khớp cả ID/name/slug khi không
còn association. Nếu còn liên kết thì dừng, không cascade/xóa truyện hoặc reset
sequence. Không cleanup hai genre trong lượt này.

## 6. Bàn giao và manual testing

- Website: http://localhost:3000 — Next production build, env Staging, PID1776.
- Express: http://localhost:4000 — PID13520, `supabase-novel-staging`, runtime
  `novely_auth_staging`; `/api/v1/health` và `/api/v1/health/ready` phải 200.
- Hậu kiểm cuối: website, Next `/api/health`, Express health và ready đều 200;
  receipt `backend/.local/browser-novel/final-health.json`. Hai listener còn chạy.
- Giữ nguyên AUTH_SECRET Staging và runtime mode; không thay env Production.
- Credential nằm ngoài Git tại `C:\Novely_Backups\novely-next-staging.env` và
  `C:\Novely_Backups\novely-staging-runtime.env`. Không dùng source/admin env
  để chạy ứng dụng. Không cần cung cấp thêm credential cho phần đã nghiệm thu.

Để thử thủ công: mở `/auth`, đăng ký tài khoản mới rồi `/Writer/new`; chọn genre
ID5/6, tải PNG/JPEG/WebP ≤750 KiB, tạo truyện. Mở Writer detail để sửa metadata,
thể loại/bìa; thêm draft rồi publish; mở public detail/reader ở cửa sổ khác,
sửa chương và reload reader. Kiểm tra statistics, xóa chương/truyện bằng UI.
Profile/avatar/follow nằm tại `/users/me` và trang user khác. Tài khoản/ảnh do
người dùng tự tạo sau bàn giao không thuộc cleanup của automated smoke.

Nếu hai server đã dừng, chạy tại root repository trong hai terminal riêng:

```powershell
node --env-file=C:/Novely_Backups/novely-staging-runtime.env backend/src/server.js
```

```powershell
node backend/scripts/next-staging.cjs start --hostname localhost --port 3000
```

Launcher Next đã có từ BE03, nạp env Staging trong process và pin URL; không
ghi đè `.env` repo. Nếu source được sửa sau bàn giao, build lại khi Next đã dừng:

```powershell
node backend/scripts/next-staging.cjs build --webpack
```

Không khởi chạy bản thứ hai khi port đang có server. Cold readiness có thể 503
trong lúc admission, sau đó phải 200; không bỏ guard. Server cuối lượt được để
chạy để kiểm thử thủ công; PID và health receipt ở vùng ignored.

## 7. Danh sách file và giới hạn nghiệm thu

10 files thuộc BE04.7:

- `src/server/services/novels.js`
- `src/server/services/chapters.js`
- `src/server/services/genres.js`
- `src/server/services/catalog.js`
- `src/server/services/writer.js`
- `src/app/Writer/actions.js`
- `src/server/backend-auth-user.js`
- `tests/writer-service.test.mjs`
- `tests/browser-novel-chapter-staging.mjs`
- `docs/be04-7-novel-chapter-browser-acceptance.md`

Không sửa backend API đã nghiệm thu, component/layout/CSS/routing, dependency,
schema/quyền DB/trigger, Production hoặc Vercel. Không chạy remote activation,
commit/push/merge hay bắt đầu BE05. Cache `Microsoft/` untracked có sẵn giữ nguyên.
Không có đường ghi Novel/Chapter legacy song song trong phạm vi adapter.

**Giới hạn còn tồn tại:** lint tổng thể bị blocker Library đã nêu, được người
dùng chọn giữ nguyên. Vì vậy report này xác nhận các gate tích hợp BE04.7 đã
PASS nhưng không đánh dấu toàn bộ BE04 hoàn tất nghiệm thu kỹ thuật. Không lấy
build/scoped lint PASS thay cho full-src lint PASS. Vercel deployment verification
vẫn ngoài phạm vi/pending; không resume hoặc đánh đồng localhost với deployment.
Old-cover deletion vẫn disabled theo proposal; smoke cleanup riêng đã dọn cả
cover cũ của synthetic actors, không bật xóa tự động cho dữ liệu manual.

## 8. Sửa lỗi thể loại từ manual testing — 29/11/2026

Phần này cập nhật kết quả lượt đầu ở trên, trên base `e30fa87`. Không xử lý
blocker lint Library; không thay UI, schema, quyền hoặc dữ liệu Production.

**Nguyên nhân đã tái hiện bằng Chrome:** chọn `Synthetic staging` ở Writer tạo
truyện gửi `genreIds[0]=-2504`; Next Zod `.positive()` trả nguyên thông báo
`Too small: expected number to be >0`. Receipt ignored
`backend/.local/browser-novel/genre-reproduction.json`; tài khoản tái hiện đã dọn.

Schema vật lý dùng SMALLINT/identity nên chứa được số âm, nhưng điều đó không
quy định nghiệp vụ Writer. `database/tests/staging-legacy-fixture.sql:1` xác định
explicit negative IDs là synthetic, và dòng 9 chèn `-2504` bằng OVERRIDING SYSTEM
VALUE. Writer Actions cũ và hợp đồng BE04.1 đều yêu cầu positive IDs. Vì vậy đây
là fixture migration legacy, không phải lý do nới validation hay sửa ID database.

**Bản sửa:**

- `src/server/services/writer.js`: chỉ `listGenreOptions` lọc ID không phải số
  nguyên an toàn/dương. `listGenres` public giữ nguyên, không sửa ID5/6 hoặc genre
  legacy. `getMyNovel` vẫn giữ đầy đủ `genreIds`, không lọc liên kết của truyện.
- `src/app/Writer/actions.js` và
  `backend/src/modules/novels/novel-write-input.js`: lỗi kiểu/int/positive genre
  dùng `Thể loại không hợp lệ.`; duplicate cũng bị từ chối với cùng thông báo.
  Empty list giữ `Vui lòng chọn ít nhất một thể loại.`; không đổi giới hạn chọn.
- `backend/src/modules/novels/writer-write.service.js`: khi cập nhật, sau ownership
  và row lock, đọc liên kết trong cùng transaction; nếu còn genre ID <=0 thì trả
  409 `LEGACY_GENRE_REVIEW`, không thay metadata hoặc thay thế liên kết. Thông báo:
  `Truyện đang liên kết thể loại legacy không hợp lệ. Cần rà soát dữ liệu trước khi cập nhật; liên kết hiện tại được giữ nguyên.`
  Guard ngăn cả request cố thay toàn bộ bằng ID dương. Không thêm quyền/RLS;
  chỉ dùng SELECT novel_genres đã có. Việc xử lý dữ liệu legacy cần review riêng.

**Kiểm thử bổ sung:** 15/15 tests Auth/BFF/Writer adapter/action và 10/10 tests
Novel write Local trên role giới hạn PASS. Build Next và lint sáu file code/test
thay đổi PASS. Browser smoke mở rộng kiểm negative ID, 0, positive hợp lệ 5/6,
positive không tồn tại 32767, duplicate, empty; kiểm create options, và edit
synthetic novel được gắn riêng genre legacy bằng admin fixture. UI gửi negative
ID nhận lỗi Việt, direct API thay bằng positive nhận 409 và liên kết âm vẫn còn.
Chỉ tháo liên kết fixture do test vừa gắn, không đụng novel legacy/manual có trước.

File thay đổi trong lượt sửa: hai file backend nêu trên, Writer service/Actions,
`tests/writer-service.test.mjs`, `tests/browser-novel-chapter-staging.mjs` và báo cáo
này. Không stage/commit/push/merge. Các kết quả browser/cleanup và PID cuối của
lượt sửa được ghi ở receipt ignored, không dùng PID cũ tại mục 6 để dừng process.

Kết quả cuối lượt sửa: browser **12/12 PASS**, prefix `be047dc22acad85`,
passed/cleanup=true; dọn 2 users/4 ảnh, hash cả 21 bảng khớp baseline và giữ genre
5/6 cùng dữ liệu manual. Next PID10844 tại http://localhost:3000; Express PID35572
tại http://localhost:4000. Website, health và ready cuối lượt đều200, receipt
`backend/.local/browser-novel/genre-fix-health.json`. Hai server được giữ chạy.
Lỗi manual testing này đã xử lý; blocker lint Library tổng thể vẫn giữ nguyên.

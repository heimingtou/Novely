# PC01 — Source integration BE01–BE06

Ngày 01/12/2026. **Source integration và các kiểm thử PC01 PASS; chưa sẵn sàng
Production cutover. Không có commit/push/deploy trong lượt này.**

## Git và nguồn tích hợp

Working tree ban đầu: `feature/social-interaction`, HEAD `f72add1`, tracked clean;
chỉ `Microsoft/` untracked có sẵn, giữ ngoài scope. Đã `git fetch origin` và dùng
remote refs mới nhất tại thời điểm fetch, không suy từ tên branch/PR.

| Ref | Commit | Tree |
| --- | --- | --- |
| origin/main | `9a5aeea4086e829482717de337a43c17e43a9378` | `71b4c515a0333ba2dafb4c782545378354dfbdb8` |
| origin/feature/library-reading | `f7d388f62af85b9e55a03eefd95822c86b3bb72c` | `086619a2e1af50161776c3ff6f2666f50a3bc8c0` |
| origin/feature/social-interaction | `f72add1edec9e8f6f996f6da597ef8cfe0627a30` | `086619a2e1af50161776c3ff6f2666f50a3bc8c0` |

Hai feature tree **giống hệt**, social HEAD là ancestor của library HEAD. Merge-base
main/library: `ef05a289fd90a8d81fc6c00c5e3706a46ff3455f`. Ahead/behind so merge-base:
main6 commits riêng, library25 commits riêng. Main6 commits:

- `affa61e` PR32 — Backend Foundation.
- `8b17d7c` style chatbot.
- `3e21e71` chatbot complete.
- `a69265c` PR36 chatbot.
- `b99a25d` fix logout.
- `9a5aeea` PR37 chatbot.

PR33=`2cecbbe`, PR34=`1d0cfee`, PR35=`0451d51`, PR38=`f7d388f`. Các merge-wrapper
HEAD33–35 **không** phải ancestor của library HEAD hiện tại; không được kết luận
ngược từ lời mô tả PR. Các source milestones `ef05a28` (Foundation), `8fad0d0`
(Auth/User), `39f771c` (Novel/Chapter), `d0df2e0` (Library/Reading), `f72add1`
(Social) **đều là ancestors** của library HEAD; tree equality xác nhận source BE01–06.

Đã thực hiện:

```text
git switch --create integration/backend-be01-be06 origin/main
git merge --no-ff --no-commit origin/feature/library-reading
```

Merge thông thường thành công, **0 textual conflicts**, dừng trước commit.
Branch tích hợp bỏ upstream `origin/main` tự gán để tránh push nhầm. HEAD/ORIG_HEAD
vẫn `9a5aeea`, MERGE_HEAD=`f7d388f`. Không chuyển/sửa/merge local main, không reset,
force-push, xóa branch, hoặc tạo PR. Merge vẫn in progress để người dùng review.

## Semantic integration và bảo toàn chức năng

Không dùng whole-tree ours/theirs. Backend runtime/modules, Prisma models, access/
recovery SQL, admission/verifiers/manifests và BFF adapters BE03–06 giữ source
feature đã nghiệm thu. Chatbot API/library/rules/components/CSS/image, mount trong
RootLayout, Homepage/Hero và migration genre description giữ các thay đổi main.
Hai semantic adjustments:

1. **Navbar logout:** main bọc async logout button trong Link `/`, có thể điều
   hướng trước khi Server Action xóa cookie xong. Giữ ý định về Homepage nhưng
   dùng cùng button/style, `await logout(); router.replace('/')`; bỏ nested link.
   Offline production-browser smoke xác nhận vẫn ở `/library` trong lúc logout
   pending, cookie được xóa rồi mới về `/`, chỉ1 logout POST.
2. **Canonical schema:** main `schema.sql` không chỉ thêm description; nó thay
   executable19-table target bằng context snapshot21 bảng, bỏ supporting indexes,
   functions/counter triggers và có split/duplicate FK không thực thi được.
   Theo lựa chọn người dùng trong PC01, khôi phục đúng blueprint BE01 từ feature,
   chỉ thêm `genres.description text` nullable/nodefault và chú thích mục đích.
   Lưu **nguyên bytes** snapshot main trong
   `database/reference/20261130-main-schema-snapshot.sql`, kèm README cảnh báo.

Canonical target Local đã CREATE thành công trong schema tạm/rollback:19 tables,
27 explicit indexes,11 triggers. Negative diagnostics cho snapshot main:42710
duplicate `fk_reading_progress_chapter`; sau chỉ rename duplicate trong diagnostic
copy,42830 vì referenced key không unique. Không áp dụng các sửa thử này vào
snapshot, cloud hoặc migration đã duyệt.

## Dependency và checkout reproducibility

- Root/Backend dependencies hiện có không xung đột version. Backend giữ Prisma/
  adapter7.10.1, pg8.23.1, bcryptjs3.0.3, jose6.2.18, Zod4.6.5. Không nâng package.
- Next Auth Server Actions import Zod nhưng root chỉ nhận Zod từ dev ESLint
  dependency. Đã khai báo runtime dependency trực tiếp **Zod4.6.5**, đồng bộ root
  lock entry và bỏ dev-only flag của đúng leaf package. Giữ resolved/integrity/
  version cũ, không thêm package/version mới. `npm ls --omit=dev --depth=0 --offline`
  xác nhận Zod runtime hiện diện. Backend package/lock không chỉnh ngoài nội dung merge.
- `npm install --package-lock-only --offline` không hoàn tất vì cache thiếu tarball
  optional `@tailwindcss/oxide-wasm32-wasi`. Không chuyển sang tải online. Lock được
  cập nhật tối thiểu cho package đã resolve, không tuyên bố fresh install từ cache
  rỗng đã PASS; build dùng dependencies đã cài và khai báo mới.
- Checkout Windows đã chuyển6 SQL proposals từ LF sang CRLF, làm raw hashes khác
  manifest. Đối chiếu từng reviewed Git blob và manifest, chứng minh chỉ khác EOL,
  phục hồi **đúng bytes đã duyệt**. Thêm `.gitattributes` pin LF cho proposals,
  canonical schema và reference SQL. Không sửa hash, verifier hoặc quyền SQL.
  Raw hash tests fail trước sửa EOL rồi PASS với hashes nguyên trạng.

## Genre description, Prisma và admission compatibility

`20261130_01_add_genre_description.sql` giữ nguyên từ main: BEGIN, timeouts,
preflight existence của public.genres, ADD COLUMN IF NOT EXISTS description text,
NOTIFY PostgREST, COMMIT. Nó không target-pin project/role/TLS hoặc audit existing
column type/ACL; không tự bảo đảm an toàn chỉ bằng IF NOT EXISTS. PC01 chỉ thử trên
**disposable Local clone**, không kết nối Supabase.

| Layer | Ảnh hưởng được xác minh từ source/Local |
| --- | --- |
| Existing21-table transition | Nullable TEXT/nodefault thêm1 cột, không thêm bảng; Local functions unchanged, apply2 lần idempotent với đúng shape |
| Prisma baseline + transition | Genre model chưa có description. Client vẫn select projection3 fields cũ và đọc được sau ADD COLUMN; không introspect/update model hoặc db push. Chưa có typed API cho field mới |
| Express genre DTO | Repository/BFF vẫn genre_id/name/slug, không query hoặc trả description; Writer validation/genre ID rules giữ nguyên |
| Restricted column grants | SELECT3 cột cũ vẫn được; SELECT description trả42501 trên Local role. Không auto thêm grants để hỗ trợ chatbot |
| Strict Novel/Library/Social admission | catalog.columns JSON thay đổi nên schemaHashes.columns hiện tại sẽ mismatch sau cloud ADD COLUMN, dù counts21/44/156/16/13/0 có thể vẫn giữ. Phải review migration/admission delta riêng, không chỉ sửa hash để PASS |
| Auth-only admission | Kiểm permissions/table/function/policy, không cùng catalog column hash gate. Không khẳng định mọi mode đều reject extra ungranted column theo cùng cách |
| Production Foundation profile | Chỉ read-only genres, table SELECT; verifier không pin cùng column hash và không đủ quyền BE03–06. Không thể dùng profile này như full Production runtime |
| Chatbot main | Đọc public data qua server-only Supabase admin client, tách khỏi Express runtime role; published novel/chapter filters và chapter_contents read path được giữ |

Chatbot `fetchGenreCatalog` luôn SELECT description. Trong route, non-plot novel
recommendations gọi catalog trước; nếu cột chưa có thì lookup trả503. Fallback
missing-description trong `findRecommendedNovels` chỉ bảo vệ nested novel query,
**không bảo vệ catalog lookup trước đó**. CPU/mocked tests xác nhận đúng giới hạn
này; không thay nghiệp vụ chatbot để che migration/admission blocker.

`chapter_contents` phải tiếp tục tồn tại/đồng bộ với chapters.content để chapter
search chatbot đọc đúng. BE02.4/BE04 compatibility triggers và fingerprints không
sửa; canonical19-table target **không phải** script thay thế21-table live database.
Không chạy canonical/reference SQL lên database hiện có.

Không biết trạng thái apply genre migration thực tế trên Production/Staging từ
lượt này: chỉ có source và evidence BE01–06 trước đó. Không suy ra live schema từ
main hoặc website. Cần audit cloud được duyệt riêng trước quyết định rollout.

## Kiểm thử PC01

| Check | Kết quả |
| --- | --- |
| Frontend/BFF + chatbot unit/regression | **51/51 PASS**: actual adapters/transport với mock IO, Auth/User/session, Library/CAS, Social17 mappings, Writer, i18n;4 chatbot cases giữ intent/public filters/provider response/source whitelist và missing-column boundary |
| Admission/config/error/readiness scoped | **39/39 PASS** sau EOL repair; old modes/Production guard, exact SQL hashes, role/TLS rejection, safe error mapping/readiness; không mở cloud connections |
| PostgreSQL Local integration mới | **3/3 PASS**: migration trên clone, restricted LOGIN column denial/Prisma projection, snapshot negative DDL và canonical19-table target/index/trigger preservation; cleanup DB/role/schema tạm verified |
| Prisma transition validate | PASS; warning composite SET NULL đã có, actual partial-column FK được BE02/BE05 kiểm chứng trước đó, không tự sửa model/FK |
| Full-src + scoped new tests ESLint | **0 errors,6 warnings**:2 Library img có sẵn,4 chatbot Image thiếu alt inherited từ main; không disable lint/redesign |
| Next production build cuối | PASS, gồm `/api/chatbot`; synthetic process-only configuration, không đọc/sửa cloud env files |
| Offline production-browser smoke | **4/4 PASS**:7 Home sections/Hero/chatbot mount, chat open/send/mock reply/source link/close, logout cookie-before-Home, public adapter omit cookie và0 page errors |
| Whitespace / conflict markers | Code diff checks PASS; no unmerged paths. Full cached check flags5 context/addition lines inside the unchanged historical BE05 `.patch` artifact; see note below |

Tổng Node tests trong scope: **93/93 PASS**, cộng4 offline-browser smoke groups.
Không chạy lại toàn Foundation, cloud activation hoặc BE01–06 browser suites.
Backend ứng dụng không đổi; tái sử dụng evidence đã nghiệm thu, chỉ test lại những
boundary source/config/schema chịu ảnh hưởng tích hợp.

Build/browser dùng config **giả lập trong process**, HTTP backend fixture localhost
và mocked Gemini response. Guard chặn outbound Supabase/Gemini; không có request
cloud được phép. Không gọi các receipt đó là live API/provider/Production evidence.
Các Local DB tests guard127.0.0.1/novely_restore_test, clone metadata vào DB dùng1
lần, không copy user rows, dọn role/DB; không thay database source hoặc cloud.

## Production cutover blockers — chưa được mở

Production do nhóm xác nhận: `https://novely-two.vercel.app/`, Vercel, deploy từ
main; giữ website và Supabase Production hiện có. PC01 không truy cập/deploy chúng.

1. Express Production endpoint/hosting/HTTPS/readiness chưa sẵn sàng. BFF hiện chỉ
   allow localhost4000 + Staging ref; thay env sang Production đơn thuần sẽ bị từ chối.
2. Full Production Auth/User/Novel/Library/Social admission profile, reviewed
   role/grants/RLS/functions chưa được chuẩn bị/duyệt. Foundation `supabase` chỉ
   read-only genres; không mượn Staging mode hoặc nới guard.
3. Storage adapters hiện cố ý deny Production ref cho avatar/covers. Cần rollout
   config/bucket/security được duyệt riêng, không xóa guard trong source integration.
4. Cần chốt audit/apply status và rollout genre.description cùng Prisma/DTO/grants/
   strict admission delta khi thực sự cần. Không có cloud audit hoặc permission
   change trong PC01; counts đơn thuần không đủ chứng minh compatibility.
5. CORS Vercel origin, BFF allowlist/HTTPS URL, trusted proxy/cookie/session/secret
   alignment với Next Production và Storage config cần plan/test riêng. Không đọc,
   thay hoặc rotate các env hiện có trong lượt này.
6. Chatbot server provider/env + descriptions cần kiểm tra trên target được duyệt;
   mocked tests không chứng minh Gemini credentials/model hoặc live curated data.

**Không merge main:** việc đó có thể tự deploy Frontend trỏ backend chưa sẵn sàng.
PC01 bàn giao local integration branch để review trước, không mở BE07–BE10.

## Files và trạng thái bàn giao

Thay đổi PC01 ngoài merge tự động:

- `.gitattributes` — pin canonical SQL bytes, không nới verifier.
- `database/schema.sql` — canonical19-table blueprint + nullable description.
- `database/reference/20261130-main-schema-snapshot.sql`, `database/reference/README.md`.
- `src/components/navbar/navbar.js` — giữ logout-to-Home sau await.
- `package.json`, `package-lock.json` — direct existing Zod runtime dependency.
- `tests/pc01-chatbot-integration.test.mjs`, `tests/pc01-browser-smoke.mjs`.
- `backend/integration-prep-tests/pc01-genre-description.test.js`.
- `src/lib/social-model.mjs` — bỏ1 blank line thừa cuối file, không đổi logic.
- `docs/pc01-source-integration.md` — báo cáo này.

Danh sách đầy đủ phần merge được ghi ở appendix bên dưới. Không có blanket
ours/theirs. Main chatbot source giữ nguyên bytes; chỉ Navbar logout integration
và canonical schema được điều chỉnh có lý do ở trên. Backend runtime/admission/
manifest/SQL grants giữ nguyên feature source.

`docs/be05-6-library-lint-only.patch` giữ nguyên historical bytes từ feature, gồm
trailing spaces trong chính patch/context. Không sửa evidence hoặc disable check
qua attributes. Lệnh dưới chỉ kiểm source ngoài artifact này và PASS:

```powershell
git diff --cached --check -- . ':(exclude)docs/be05-6-library-lint-only.patch'
```

Full cached check vẫn báo các dòng7/13/17/53/62 của artifact. Đây là hạn chế vệ sinh historical patch,
không phải whitespace error trong source chạy hoặc conflict chưa resolve.

Receipts/logs/scripts/screenshot Local ignored: `backend/.local/pc01/` gồm ancestry,
stopped-server receipts, schema diagnostic copies, EOL receipt, offline smoke,
build scripts/guard. Không env, password, keys, logs/cache hoặc data thật được thêm
Git. `Microsoft/` không stage/đụng tới.

Hai server Staging cũ đã dừng đúng PID để PC01 không truy cập cloud. Offline mock
backend/Next dùng cho smoke cũng đã đóng. Không khởi động lại cloud mode. Nhánh
integration giữ merge in progress, không commit/push/merge main. Các source thay
đổi thuộc PC01 được stage cụ thể để review; không stage file ngoài scope.


## Appendix — staged file list versus origin/main

198 files (including this report). Status A/M follows Git.

<details>
<summary>Full file list</summary>

```text
A	.gitattributes
M	AGENTS.md
M	backend/.env.example
M	backend/README.md
A	backend/auth-tests/auth.test.js
A	backend/integration-prep-tests/helpers/limited-local.js
A	backend/integration-prep-tests/limited-role.test.js
A	backend/integration-prep-tests/pc01-genre-description.test.js
A	backend/integration-prep-tests/storage.test.js
A	backend/library-tests/admission.test.js
A	backend/library-tests/library.test.js
A	backend/novel-tests/catalog.test.js
A	backend/novel-tests/chapter-write.test.js
A	backend/novel-tests/helpers/faults.js
A	backend/novel-tests/helpers/local.js
A	backend/novel-tests/novel-write.test.js
A	backend/novel-tests/proposal.test.js
A	backend/novel-tests/read.test.js
A	backend/novel-tests/storage-parser.test.js
A	backend/novel-tests/write-integrity.test.js
M	backend/package-lock.json
M	backend/package.json
A	backend/scripts/next-staging.cjs
A	backend/social-tests/admission.test.js
A	backend/social-tests/pool-admission.test.js
A	backend/social-tests/pool-repair.test.js
A	backend/social-tests/schema-trust.test.js
A	backend/social-tests/social.test.js
M	backend/src/app.js
M	backend/src/config/database.js
M	backend/src/config/env.js
A	backend/src/database/actor-context.js
A	backend/src/database/admitted-pool.js
M	backend/src/database/prisma.js
A	backend/src/database/staging-auth-plan.json
A	backend/src/database/staging-auth-policies.json
A	backend/src/database/staging-library-plan.json
A	backend/src/database/staging-library-policies.json
A	backend/src/database/staging-novel-plan.json
A	backend/src/database/staging-novel-policies.json
A	backend/src/database/staging-social-plan.json
M	backend/src/database/transaction.js
A	backend/src/database/verify-auth-staging.js
A	backend/src/database/verify-library-staging.js
A	backend/src/database/verify-novel-staging.js
A	backend/src/database/verify-social-privileges.js
A	backend/src/database/verify-social-staging.js
M	backend/src/middlewares/error-handler.js
A	backend/src/modules/auth/auth.repository.js
A	backend/src/modules/auth/auth.routes.js
A	backend/src/modules/auth/auth.service.js
A	backend/src/modules/auth/password.js
A	backend/src/modules/auth/session.js
A	backend/src/modules/auth/token.js
A	backend/src/modules/auth/validation.js
M	backend/src/modules/health/health.repository.js
A	backend/src/modules/library/library.repository.js
A	backend/src/modules/library/library.routes.js
A	backend/src/modules/library/library.service.js
A	backend/src/modules/library/library.validation.js
A	backend/src/modules/novels/cover-storage.js
A	backend/src/modules/novels/novel-input.js
A	backend/src/modules/novels/novel-presenters.js
A	backend/src/modules/novels/novel-write-input.js
A	backend/src/modules/novels/novels.repository.js
A	backend/src/modules/novels/novels.routes.js
A	backend/src/modules/novels/novels.service.js
A	backend/src/modules/novels/writer-read.service.js
A	backend/src/modules/novels/writer-write.repository.js
A	backend/src/modules/novels/writer-write.service.js
A	backend/src/modules/novels/writer.repository.js
A	backend/src/modules/novels/writer.routes.js
A	backend/src/modules/social/social.repository.js
A	backend/src/modules/social/social.routes.js
A	backend/src/modules/social/social.service.js
A	backend/src/modules/users/avatar.js
A	backend/src/modules/users/profile-input.js
A	backend/src/modules/users/profile-model.mjs
A	backend/src/modules/users/supabase-avatar-storage.js
A	backend/src/modules/users/users-write.repository.js
A	backend/src/modules/users/users-write.service.js
A	backend/src/modules/users/users.repository.js
A	backend/src/modules/users/users.routes.js
A	backend/src/modules/users/users.service.js
M	backend/src/routes.js
M	backend/src/shared/errors/database-error.js
A	backend/staging-prep-tests/admission-mode.test.js
A	backend/staging-prep-tests/helpers/novel-target.js
A	backend/staging-prep-tests/library-activation.mjs
A	backend/staging-prep-tests/library-live.pg17.mjs
A	backend/staging-prep-tests/library-pool-readonly.pg17.mjs
A	backend/staging-prep-tests/novel-admission.test.js
A	backend/staging-prep-tests/read-scope.test.js
A	backend/staging-prep-tests/runtime-novel.pg17.mjs
A	backend/staging-prep-tests/runtime.pg17.mjs
A	backend/staging-prep-tests/social-live.pg17.mjs
M	backend/tests/database-errors.test.js
M	backend/tests/readiness.test.js
A	backend/user-tests/user-profile-read.test.js
A	backend/user-tests/user-profile-write.test.js
A	database/checks/be03-5b-staging-audit.sql
A	database/proposals/be03-5b-staging-admission-plan.json
A	database/proposals/be03-5b-staging-auth-user-role.sql
A	database/proposals/be03-5b-staging-controlled-recovery.sql
A	database/proposals/be03-5b-staging-storage-plan.json
A	database/proposals/be04-6-admission-delta.json
A	database/proposals/be04-6-covers-plan.json
A	database/proposals/be04-6-novel-read-access.sql
A	database/proposals/be04-6-novel-write-access.sql
A	database/proposals/be04-6-staging-recovery.sql
A	database/proposals/be05-library-access.sql
A	database/proposals/be05-library-recovery.sql
A	database/proposals/be06-social-access.sql
A	database/proposals/be06-social-recovery.sql
A	database/reference/20261130-main-schema-snapshot.sql
A	database/reference/README.md
M	database/schema.sql
A	docs/be03-1-auth-user-contract.md
A	docs/be03-2-authentication-acceptance.md
A	docs/be03-3-user-profile-read-acceptance.md
A	docs/be03-4-user-profile-write-acceptance.md
A	docs/be03-5a-auth-user-integration-acceptance.md
A	docs/be03-5b-browser-auth-user-acceptance.md
A	docs/be03-5b-staging-activation-acceptance.md
A	docs/be03-5b-staging-preparation.md
A	docs/be04-1-novel-chapter-contract.md
A	docs/be04-2-to-5-novel-chapter-acceptance.md
A	docs/be04-6-novel-chapter-staging-acceptance.md
A	docs/be04-6-novel-chapter-staging-proposal.md
A	docs/be04-7-novel-chapter-browser-acceptance.md
A	docs/be05-1-library-reading-contract.md
A	docs/be05-2-to-4-library-reading-acceptance.md
A	docs/be05-5-library-reading-staging-acceptance.md
A	docs/be05-5-library-reading-staging-proposal.md
A	docs/be05-6-library-lint-only.patch
A	docs/be05-6-library-reading-browser-acceptance.md
A	docs/be06-1-social-interaction-contract.md
A	docs/be06-2-to-4-social-interaction-acceptance.md
A	docs/be06-5-social-interaction-staging-acceptance.md
A	docs/be06-5-social-interaction-staging-proposal.md
A	docs/be06-5a-pool-admission-fix.md
A	docs/be06-5b-social-interaction-staging-retest.md
A	docs/be06-5c-pool-repair-fix.md
A	docs/be06-5d-social-interaction-staging-acceptance.md
A	docs/be06-6-social-interaction-browser-acceptance.md
A	docs/pc01-source-integration.md
M	package-lock.json
M	package.json
M	src/app/Writer/actions.js
M	src/app/auth/actions.js
A	src/app/library/actions.js
M	src/app/library/page.js
A	src/app/library/useLibrary.js
M	src/app/novels/[id]/chapters/[chapterNumber]/page.js
M	src/app/novels/[id]/page.js
A	src/app/social/actions.js
M	src/app/users/actions.js
M	src/components/navbar/navbar.js
M	src/components/novel-detail/NovelActions.jsx
A	src/components/novel-detail/NovelSocial.jsx
M	src/components/novel-detail/ResumeReading.jsx
M	src/components/reader/ReaderClippings.jsx
M	src/components/reader/ReaderDiscussion.jsx
M	src/components/reader/ReadingPage.jsx
M	src/components/reader/useReaderStorage.js
A	src/components/social/ChapterView.jsx
A	src/components/social/SocialLike.jsx
A	src/components/social/useSocialScope.js
M	src/lib/i18n/messages.mjs
A	src/lib/reading-client.js
A	src/lib/reading-sync.mjs
A	src/lib/social-model.mjs
M	src/server/auth/dal.js
A	src/server/backend-auth-user.js
M	src/server/services/catalog.js
M	src/server/services/chapters.js
M	src/server/services/genres.js
A	src/server/services/library.js
M	src/server/services/novels.js
M	src/server/services/profiles.js
A	src/server/services/social.js
M	src/server/services/users.js
M	src/server/services/writer.js
A	tests/auth-user-integration.test.mjs
A	tests/browser-auth-user-staging.mjs
A	tests/browser-library-reading-staging.mjs
A	tests/browser-library-storage.mjs
A	tests/browser-novel-chapter-staging.mjs
A	tests/browser-social-staging.mjs
A	tests/helpers/library-staging-env.mjs
A	tests/helpers/social-staging-env.mjs
A	tests/library-actions.test.mjs
A	tests/pc01-browser-smoke.mjs
A	tests/pc01-chatbot-integration.test.mjs
A	tests/reading-sync.test.mjs
A	tests/social-actions.test.mjs
A	tests/social-client.test.mjs
M	tests/writer-service.test.mjs
```

</details>

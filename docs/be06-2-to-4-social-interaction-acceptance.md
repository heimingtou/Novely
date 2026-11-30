# BE06.2–BE06.4 — Social & Interaction Local acceptance

## Bổ sung BE06.4 Security Final Check — 30/11/2026

**PASS Local, chưa cloud activation.** Review đã chấp thuận path tương thích legacy;
gate mới bắt buộc trước Staging là toàn bộ `public` phải tin cậy, không chỉ runtime.

- `verify-social-privileges.js` nay kiểm PUBLIC schema ACL (kể cả default ACL),
  effective CREATE của mọi role thường, runtime và các tên `anon`, `authenticated`,
  `service_role`, `authenticator`. NOLOGIN/NOINHERIT/BYPASSRLS không là tiêu chí trust.
- Kiểm `pg_has_role(...,'USAGE')` và `'SET'` tới **mọi** role có effective CREATE,
  bao gồm membership nhiều cấp; thêm từ chối đường ADMIN OPTION có thể cấp lại
  membership. Test chứng minh NOINHERIT có effective CREATE=false nhưng SET=true
  vẫn bị từ chối. Không suy trust từ membership tới owner như guard EXECUTE cũ.
- Trust chỉ dành reviewed function owners trong manifest, `supabase_admin`,
  virtual `pg_database_owner`, và superusers vốn có quyền quản trị. Runtime và
  bốn application-facing names luôn bị kiểm như untrusted dù có trong owner list
  hoặc mang thuộc tính admin. Ordinary DB owner/member vào trusted owner có
  CREATE cũng bị từ chối. Không tự REVOKE bất kỳ quyền platform nào.

Audit resolve: workflow truy cập business tables bằng schema-qualified names;
counter triggers legacy không có SET path riêng nên kế thừa path của definer.
`pg_catalog` đứng đầu cho builtin types/functions/operators, `public` chứa bảng
thật trước `pg_temp`. Temp schema chỉ tham gia resolve relations/types, không
resolve function/operator. Không được diễn giải pg_catalog-first là đủ an toàn
nếu public còn untrusted CREATE: overload/resolution vẫn cần trusted-schema gate.
Nguồn chính thức: [PostgreSQL17 search_path](https://www.postgresql.org/docs/17/runtime-config-client.html),
[schemas](https://www.postgresql.org/docs/17/ddl-schemas.html),
[USAGE/SET/MEMBER semantics](https://www.postgresql.org/docs/17/functions-info.html).

Test mới `backend/social-tests/schema-trust.test.js` dùng restricted LOGIN thật:
PUBLIC/runtime/arbitrary NOLOGIN CREATE, inheritance, SET-only, ADMIN-only; role
tên app được tạo disposable nếu chưa có, không sửa platform role tồn tại. Kiểm
trusted owner hợp lệ PASS trước khi thêm đường capability rồi FAIL, gỡ đúng
test grant thì PASS lại. Verifier luôn chạy dưới runtime, admin chỉ dựng/tamper
fixture trong database Local dùng một lần.

Temp test sử dụng PUBLIC TEMP như baseline Staging trong clone Local riêng; tạo
temp novels/chapters với counters777, temp now()/operator+, đặt caller path
`pg_temp,public,pg_catalog` để chắc chắn có shadow thực. Gọi qualified workflow
trên cùng connection: counter public tăng đúng1, temp counters vẫn777; comment
timestamp không dùng temp now1900, soft-delete giảm active counter về0. Không
thay trigger hoặc tăng quyền runtime lên public CREATE để test PASS.

Kết quả: **85/85 PASS**, gồm20 Social tests (tính cả parent suites) và65 regression
Library/Novel liên quan. Lệnh:

```powershell
node --test --test-concurrency=1 backend/social-tests/*.test.js backend/library-tests/*.test.js backend/novel-tests/*.test.js
```

Scoped lint, syntax và diff-check PASS. Cleanup drop đúng aux roles/test DB/LOGIN,
giữ source metadata; không cloud/credential mới. Thay đổi lượt final check:
verifier hiện có, test mới, helper novelLocal thêm tùy chọn publicTemp mặc địnhfalse,
báo cáo này và proposal Staging. Không đổi access SQL/recovery/function hashes,
manifest/policies hoặc17 API. Không có blocker Local; trusted-role/CREATE thực
tế trên PG17 vẫn phải audit tại preflight Staging. Nếu FAIL, dừng và báo role/path,
không tự sửa quyền platform hoặc nới verifier.

Ngày 30/11/2026, branch `feature/social-interaction`. **PASS phạm vi Local và
chuẩn bị security candidate** theo quyết định đã duyệt sau BE06.1. Chưa activation
Staging, chưa browser integration hoặc nghiệm thu toàn bộ BE06. Không kết nối
Production/cloud, đọc credential cloud, sửa Frontend/trigger/schema nghiệp vụ,
Vercel hoặc commit/push/merge.

## Triển khai

17 endpoints đúng candidate BE06.1:8 novel/chapter likes,4 comments,4 reviews,
1 chapter views. Router/service/repository tái sử dụng session Auth, Zod, Prisma
transaction và actor context. Không import source Next vào backend, thêm dependency
hoặc công nghệ. Mọi mutation kiểm Origin allowlist, session trừ guest view đã duyệt;
responses no-store, không nhận actor/role/counters từ body.

| Checkpoint | Kết quả |
| --- | --- |
| BE06.2 Likes | PASS: desired PUT/DELETE, PK chống duplicate, self-like cho phép, reader khác author, nhiều readers/concurrent requests, own-state projection không mở liker identity columns |
| BE06.3 Comments | PASS:1500 Unicode code points, decimal-string BigInt kể cả9007199254740993, parent cùng chapter, reply mới1 cấp, đọc legacy sâu, owner edit/delete; admin chỉ soft-delete, author không moderation |
| Tombstone/counter | PASS: replies còn, content/author=null, repeated delete giảm một lần, edit content không đổi active counter; raw runtime không SELECT content hoặc liker user_id |
| BE06.3 Reviews | PASS: UNIQUE upsert concurrent, own delete, author self-review403, rating1..5/content nullable<=3000 code points, profile reviews/top-rated vẫn tương thích |
| BE06.4 Views/daily | PASS: guest Origin, atomic3 nơi, concurrent accepted events; chapter và daily overflow rollback toàn transaction, gồm trigger like nếu daily vote overflow |
| Publication | PASS: public workflow kiểm published; own unlike/delete review cũ trên unpublish không expose target; không write từ SSR/prefetch/metadata/progress |
| Fault semantics | PASS: fail-after thực rollback; mất acknowledgement sau commit trả COMMIT_OUTCOME_UNKNOWN, row chỉ ghi1 lần, không retry/compensate |
| Security/recovery | PASS Local: owner/path/definer/PUBLIC ACL negative guards, named default ACL pg_monitor bị loại đúng4 objects; runtime LOGIN NOSUPERUSER/NOBYPASSRLS; exact inverse khôi phục baseline policies/column ACL/functions |
| BE05 union | PASS: SQL actor A không thấy progress B, không xóa bookshelf B; CAS microsecond/stale409, reader aggregate nhiều accounts, Writer delete FK SET NULL/cascade, concurrent social/Writer delete, dữ liệu novel khác còn |

Counter likes/comments chỉ do trigger legacy cập nhật; service không tăng lần2.
Function view tăng chapter.count_view + interact_novel.view + day.count_view trong
cùng transaction. UTC theo DB. Không suy tuổi/giới từ client, **giữ nguyên toàn bộ
demographic buckets**, không coi gender_other là unknown. Các số demographics
vì vậy không đại diện đầy đủ những view mới; không thay chart/Analytics BE08.

Daily count_like chỉ tăng khi novel-like INSERT thật xảy ra; duplicate PUT không
tăng, unlike không giảm, re-like tăng event mới. Chapter likes không cộng daily.
Không sửa/recalc counter legacy và không gọi recalc_counters từ API.

## Kiểm thử thực tế

```powershell
node --test backend/social-tests/*.test.js
node --test --test-concurrency=1 backend/library-tests/*.test.js backend/novel-tests/*.test.js backend/user-tests/*.test.js backend/auth-tests/*.test.js
```

- Social: **15/15 PASS**, gồm3 config/manifest/admission tests và11 Local
  workflow subtests +1 parent suite (Node test runner count). Không skip.
- Regression liên quan BE03–BE05: **115/115 PASS**, không chạy toàn Foundation.
  Các suite legacy có phần dùng owner được giữ nguyên; bằng chứng quyền Social
  là suite mới qua restricted LOGIN, không đánh đồng owner regression với RLS proof.
- Scoped ESLint, `node --check` source Social/verifier và `git diff --check` PASS.
- Fixture dùng `novelLocal`/`limitedLocal`: clone **metadata21 bảng** từ database
  Local được guard, tạo database/LOGIN dùng một lần, không copy source rows hoặc
  dùng admin làm HTTP runtime. `finally` đóng servers/pool/Prisma, drop đúng DB/role
  đã sinh, xác minh role/DB không còn và source metadata không đổi; không reset
  sequence/source DB. Không truy cập genres Staging5/6 hoặc dữ liệu manual cloud.

Lỗi đã sửa trong kiểm thử: Zod refinement BigInt chạy cả sau regex thất bại có
thể ném exception với `1e0`; đã short-circuit định dạng trước BigInt conversion,
invalid IDs trả400. Fixture FK ban đầu xóa chương published duy nhất khiến novel
unpublish và API progress đúng thiết kế trảnull; sửa fixture thêm chương published
thứ2 để kiểm chính xác SET NULL trên novel vẫn public, giữ nguyên assertion FK.

## Security candidate và giới hạn

SQL mới chỉ tạo4 SECURITY DEFINER functions, không sửa legacy triggers hoặc direct
counter UPDATE policies. Actor được kiểm lại từ DB trong function; không nhận
actor/role/counter/novel ID cũ để promotion. Functions chỉ có allowlisted operation
trong từng workflow, qualified SQL, không dynamic caller SQL. Public/tombstone
DTO được dựng trong function để không cần cấp đọc raw social identities/content.
Workflow locks user trước advisory(505,novelId), recheck target sau lock, tương
thích thứ tự Writer/Library. Guest view không giả actor.

**Điểm cần review rõ trước BE06.5:** functions dùng
`search_path=pg_catalog,public,pg_temp`, khác ý tưởng pg_catalog-only trong hợp đồng
phân tích. Legacy INVOKER triggers dùng tên bảng không qualified và cần public để
resolve. Public là schema tin cậy runtime không CREATE; pg_catalog đầu, pg_temp
cuối chống temp shadow. Các SQL authored mới đều schema-qualified. Không sửa
trigger để vượt gate. Admission mới pin đúng path/owner/body/ACL; không nới các
mode cũ. Cần review cấu hình này trong SQL candidate trước cloud apply.

| Quyền Staging dự kiến | Library baseline | Social candidate |
| --- | --- | --- |
| Tables |21|21|
| Policies |44|44|
| Column privileges |156|156|
| Table DELETE grants |13|13|
| Sequence rights |0|0|
| Public functions |12|16|

Candidate giữ nguyên union Writer descendant DELETE: quyền cleanup SQL không
đồng nghĩa quyền author moderation API. BE05 own-only policies/aggregate và mọi
fingerprint baseline giữ nguyên. Không expose generic SQL execution hoặc arbitrary
counter increments. Full PG17 target/TLS/catalog admission **chưa chạy**; Local
đã chứng minh4 workflow function hashes/ACL thực tế, kiểm config và negative guards.
Không tuyên bố full Supabase admission PASS bằng database clone thiếu platform
event trigger. Fingerprints PG18 phải đối chiếu PG17 trước activation, dừng nếu drift.

Không có event identity/tombstone mới: view/comment POST không exactly-once hoặc
chống spam; reload được event view mới. Frontend chưa gửi view hoặc dùng API mới;
không nhập demo/localStorage. Review/comment edits là last committed value wins,
không thêm CAS ngoài hợp đồng. Không triển khai UI reactions, Forum, Analytics/Admin.

## File thay đổi

- Thêm `backend/src/modules/social/social.{routes,service,repository}.js`.
- Nối router trong `backend/src/routes.js`; Local opt-in/new Social profile trong
  `backend/src/config/{env,database}.js`; dispatcher admission mới trong
  `backend/src/database/prisma.js`.
- Thêm `backend/src/database/staging-social-plan.json`,
  `verify-social-staging.js`, `verify-social-privileges.js`; verifier cũ không sửa.
- Thêm `database/proposals/be06-social-access.sql`, `be06-social-recovery.sql`.
- Thêm `backend/social-tests/{social,admission}.test.js`; test helper
  `backend/novel-tests/helpers/local.js` chỉ thêm opt-in socialEnabled mặc địnhfalse.
- Sửa duy nhất metadata tên branch BE06.1; thêm báo cáo này và proposal BE06.5.
- `Microsoft/` untracked từ trước, giữ nguyên ngoài scope.

Ứng dụng Staging đang chạy Library mode không được restart hoặc đổi env. Source
Social fail-closed trên các mode cũ; chỉ Local opt-in hoặc mode Social mới sau
admission nghiêm ngặt mới mở endpoints. Chưa tự commit/push/merge.

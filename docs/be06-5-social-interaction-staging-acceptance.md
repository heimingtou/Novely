# BE06.5 — Social & Interaction Staging activation attempt

Ngày 30/11/2026, branch `feature/social-interaction`.
**Chưa đạt nghiệm thu/enablement. Đã controlled recovery về Library baseline.**
Không sửa Production, Frontend/Vercel, schema nghiệp vụ, trigger, policies hoặc
quyền platform; không commit/push/merge. Không triển khai BE06.6/BE07/BE08.

## 1. Preflight — PASS

Tái sử dụng ba env ngoài Git đã được cung cấp, không yêu cầu lại credential,
không in secret, không đưa admin vào HTTP runtime. Project pin
`bcttdqldlvqtmepxhxwz`, Session Pooler
`aws-1-ap-northeast-1.pooler.supabase.com:5432`, database postgres, PG17 theo
identity/admission, runtime `novely_auth_staging`. Kết nối admin/runtime kiểm
CA/hostname, TLS encrypted/authorized. Không hạ SSL Enforcement hoặc verification.

Library admission nguyên trạng PASS qua LOGIN runtime độc lập. Capture metadata,
default/column/function ACL, catalog/function definitions và row count/hash21 bảng
trong READ ONLY transaction; lưu ignored, không lưu row data hoặc credentials.
SQL source hashes so exact candidate; không sửa hash hoặc verifier.

| Metadata | Baseline thực tế | Candidate đã audit | Cuối sau recovery |
| --- | --- | --- | --- |
| Tables |21|21|21|
| Policies |44|44|44|
| Column privilege rows |156|156|156|
| Public functions |12|16|12|
| Table DELETE grants |13|13|13|
| Sequence rights runtime |0|0|0|

### Public-schema trust thực tế — PASS

Audit độc lập trước cloud write trích **nguyên SQL predicate** từ
`verify-social-privileges.js`, dùng cùng runtime/expected owners. Không cần tạo4
functions trước khi audit; không thay predicate, whitelist hoặc quyền platform.

- PUBLIC CREATE=false; runtime tồn tại; unsafe_path=false; danh sách đường nguy
  hiểm rỗng. Kiểm mọi ordinary role, effective CREATE và USAGE/SET/ADMIN OPTION
  paths như reviewed verifier, không chỉ năm application roles.
- `anon`, `authenticated`, `service_role`, `authenticator`, `novely_auth_staging`:
  effective CREATE(public)=false.
- CREATE chỉ có ở trusted capabilities: `pg_database_owner`, `postgres` (không
  superuser trên Supabase), `supabase_admin` (superuser). Schema owner là virtual
  pg_database_owner; không suy thêm trust từ membership của role không tin cậy.
- Public schema ACL chỉ USAGE cho PUBLIC/app roles/runtime; không tự REVOKE quyền.

Audit được lặp lại trong apply transaction. Lỗi chuẩn bị SELECT sequence đầu
lượt do PostgreSQL đánh giá hàm privilege trên non-sequence được sửa bằng CASE
guard; transaction chỉ đọc rollback, không phải baseline drift.

## 2. Controlled apply — candidate và canonical PG17 PASS

Dừng đúng hai listener đã đối chiếu command line Staging: Next3000 PID12936,
Express4000 PID31572; không kill toàn Node. Chuẩn bị inverse/hash receipts trước
ghi. Trong transaction admin được guard: audit Library baseline lại, kiểm trust,
apply đúng access SQL với identifiers quoted. Chỉ tạo4 functions đã duyệt.

Audit trong transaction là metadata nhắm **grantee runtime**, qua cùng verifier
bằng adapter thay current_user trong SELECT, như executor BE05. Đây không được
gọi là runtime LOGIN. Chỉ COMMIT sau full candidate audit PASS; sau commit dùng
LOGIN runtime độc lập xác nhận Social admission PASS.

| Function | Canonical PG17 SHA256, khớp manifest Local PG18 |
| --- | --- |
| novely_be06_comments | `123728944a0ba683683ac17d84c95cd8c1c30beb8342bbbd575cc0ef4620f91e` |
| novely_be06_like | `55d478fa55684f27b2986c865501a602a6db417c77454854c0af0edfc3875328` |
| novely_be06_reviews | `b404de4c4028e638a39e7878b338fe44f47fd524fb936fed51dc418373ea4cc2` |
| novely_be06_view | `d9b98ff6c9f856431e6063b3284119b21ff51301684c199fe73c141a59eb9865` |

Owner/path/signatures/body/direct+effective EXECUTE ACL và schema fingerprints
được verifier exact kiểm. Không thay legacy functions/default ACL/column grants.
Runtime env vẫn Library trong toàn bộ giai đoạn candidate/live; harness dùng
Social config trong bộ nhớ để test trước enablement.

## 3. Live PG17 — FAIL concurrency, chưa đủ điều kiện enable

Harness `backend/staging-prep-tests/social-live.pg17.mjs` tái sử dụng assertion
body Social Local và regression BE05 hiện có. HTTP dùng Prisma trên restricted
LOGIN; admin chỉ bootstrap/cleanup synthetic fixtures. Không chạy negative grants
hoặc tamper quyền platform trên cloud. Pool connections phải full Social admission.

**8 nhóm hoàn tất PASS:**

1. Independent runtime Social admission và dữ liệu ban đầu không đổi.
2. 8 like APIs, duplicate/concurrent reader khác author, trigger counter và daily votes.
3. Comments Unicode/BigInt/replies/edit/moderation/tombstone và active counter.
4. Reviews unique concurrent upsert/self-review/null/bounds/own delete.
5. Guest view, Origin, atomic increments; overflow chapter rollback.
6. Legacy deeper replies/BigInt, parent membership/deleted-parent/admin edit denial.
7. Profile review/top-rated, publication và no-context SQL authorization.
8. BE05 SQL isolation/CAS/aggregates, Writer FK SET NULL/cascade và Social/Writer race.

Đã gọi đủ17 route trong các nhóm trên, nhưng **không** coi toàn bộ live suite
PASS: nhóm tiếp theo `daily overflow rolls back trigger and all view counters;
concurrent guest accepted events` FAIL tại assertion bốn response đều200. Không
bỏ test, không giảm concurrency hoặc nới assertion. Daily-overflow phần sau
assertion, live direct-counter tampering/rollback riêng, temp-shadowing và full
Auth/User/avatar regression chưa tới; giữ **pending**, không dùng Local PASS để
gắn nhãn live PASS. Các fault simulations unknown commit vẫn chỉ là bằng chứng
Local đã nghiệm thu, không giả lập mất ACK cloud trong lượt này.

### Blocker đã chẩn đoán, không tự thay runtime để vượt gate

Live receipt chưa capture mã lỗi từng failed HTTP response (đã bổ sung logger chỉ
ghi Prisma/SQLSTATE allowlist cho lần chạy sau, không raw SQL/message/credential).
Vì vậy không khẳng định chính xác mọi failed HTTP request là P2028 từ trace cũ.

Sau recovery, probe **chỉ đọc** trên Library baseline tái hiện độc lập lỗi capacity:
runtime như startup thực chỉ pre-admit một connection, bốn interactive transactions
chỉ SET TRANSACTION READ ONLY + SELECT1, giữ maxWait2000ms/timeout5000ms hiện có.

| Probe transaction | Kết quả | Thời gian |
| --- | --- | --- |
|1|PASS|641ms|
|2|P2028|2162ms|
|3|P2028|2163ms|
|4|P2028|2164ms|

Full admission trên các connection mới mất **2143–2700ms**, vượt maxWait2000ms.
Runtime pool hiện min1/idleTimeout10000ms, khởi tạo chỉ làm nóng một connection
(`backend/src/database/prisma.js`); connections có thể cần admission lại khi burst
sau idle hoặc SQL error. Đây là blocker pool lifecycle được xác nhận bằng READ
ONLY, phù hợp với failure concurrency live; không phải lý do nới security checks.

**Cần review riêng bản sửa pool/admission readiness trước thử lại BE06.5:** chuẩn
bị/duy trì đủ admitted capacity trong connection budget5 trước interactive TX,
xử lý replacement/idle connections và readiness; chứng minh cold-start/idle/burst
với đúng transaction limits. Giữ full verifier trên mỗi connection, không tăng
timeout/giảm concurrency chỉ để PASS, không retry mutation. Chưa sửa Foundation
pool hoặc API nghiệp vụ vì approval lượt này là controlled activation của artifacts
đã review, không phải thay thiết kế runtime để né failed gate.

## 4. Cleanup và controlled recovery — PASS

Hai apply attempts và hai recovery được ghi nhận, không che kết quả fail:

- Lượt đầu: candidate/admission PASS, harness ghép assertion có khai báo let
  trùng gây SyntaxError **trước fixture**. Chạy inverse đúng4 functions, Library
  admission/hash21 bảng PASS. Sửa harness, compile extraction offline trước lần sau.
- Lượt sau: apply/admission PASS, live prefix `be0657195ed83eb91`,4 synthetic
  users và các novels/chapters/interactions riêng. Concurrency FAIL; đóng HTTP/
  Prisma/pool, cleanup đúng marker+ownership, **4 users/0 Storage objects** đã dọn,
  fingerprint21 bảng khớp trước khi chạy inverse. Storage regression chưa tới,
  không upload/xóa ảnh manual.
- Inverse chỉ DROP4 reviewed signatures, không CASCADE/DROP OWNED/revoke rộng.
  Library LOGIN admission PASS; original function definitions/ACL, default ACL
  và data fingerprints khớp baseline. Không compensate counter theo outcome unknown.
  Lượt này không có COMMIT outcome unknown; các COMMIT đều nhận ACK.
- Kiểm cuối: **21/44/156/12/13/0**, row hashes **21/21 MATCH**. Không reset sequence
  (identity values có thể đã tăng do fixture), không recalc global counters, giữ
  nguyên dữ liệu manual và genres5/6.

## 5. Trạng thái bàn giao

- **Social chưa enable**; DATABASE_PROFILE vẫn `supabase-library-staging`.
  Không chạy env cutover; credential/AUTH_SECRET/Next env giữ nguyên.
- Sau xác minh recovery, khởi động lại **Express Library4000 PID23868**.
  Health và ready đều **HTTP200 sau admission**; Social route trả503 fail-closed.
  Ready đầu cold-start có503 trong khi admission đang khởi tạo, lần kiểm sau200;
  health200 không được diễn giải concurrency capacity đã PASS.
- Next3000 vẫn dừng; không triển khai BE06.6 hoặc bật Vercel.
- Toàn BE06.5 **chưa PASS**. Không tự reapply thêm hoặc bật mode Social trước khi
  blocker runtime được xử lý/review và full acceptance chạy lại thành công.

## 6. Files và receipts

File thuộc task: thêm harness live nói trên và báo cáo này; không thay API/schema,
SQL hashes/manifests, legacy triggers, admission hoặc quyền để chạy test PASS.
Harness chỉ tăng diagnostics allowlist, tách fault/negative-platform cases Local,
counter comparison giới hạn synthetic actors, BigInt fixture chọn ID chưa tồn tại.
Scoped lint, syntax và git diff --check PASS.

Receipts/scripts tạm đều ignored tại `backend/.local/social-staging/`:
`preflight.json`, `catalog-before.json`, `apply.json`,
`harness-preparation-failure.resolved.json`, `concurrency-failure.json`,
`live.json`, `recovery.json`, `pool-diagnostic.json`, `final-state.json`,
`stopped-servers.json`, Express PID/logs. Không credential trong báo cáo/Git.
`Microsoft/` untracked có trước được giữ nguyên ngoài scope.

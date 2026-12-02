# BE06.5b — Social & Interaction Staging activation retest

Ngày 30/11/2026, branch `feature/social-interaction`.
**Chưa đạt enablement. Đã controlled recovery về Library baseline.**
Giữ nguyên báo cáo/receipts lần BE06.5 thất bại và báo cáo BE06.5a. Không đổi SQL,
grants, verifiers, legacy triggers hoặc timeout để PASS. Không sửa Frontend,
Production/Vercel hoặc triển khai BE06.6/BE07/BE08; chưa commit/push/merge.

## A. Chuẩn bị

Đọc proposal BE06.5, acceptance thất bại và pool fix BE06.5a. Working tree đầu
lượt chỉ `Microsoft/` untracked, giữ ngoài phạm vi.

Harness `backend/staging-prep-tests/social-live.pg17.mjs` đã dùng cùng
createAdmittedPool/min=max5 như runtime, nhưng constructor Prisma còn thiếu
transactionOptions cho đường gọi trực tiếp. Đã đồng bộ:
`maxWait=ACQUISITION_MAX_WAIT_MS=12000`, `timeout=5000`; giữ bindAdmission cho
transaction runner. Không đổi budgets khác hoặc tạo pool thứ2.

Bổ sung `--compile-only`: compile Social/temp-shadow/Auth-Writer assertion blocks
trước đọc env/mở connection. Syntax, compile và scoped lint PASS trước apply.
Assertions nghiệp vụ vẫn lấy từ Local suites, không giảm concurrency/status yêu cầu.

Dừng đúng Express Library **PID23868**, lưu tại `stopped-servers.json`; PID34716
là tiến trình khôi phục cuối lượt. Không dùng PID trong báo cáo lịch sử để kill.
Đã kiểm command line runtime env Staging
và port4000, Next3000 không có listener. Không kill toàn bộ Node.

Các audit LOGIN độc lập được đóng trước live pool5. Admin `postgres` chỉ audit/
bootstrap/cleanup, HTTP runtime chỉ `novely_auth_staging`. Nhiều test HTTP server
cùng trỏ vào một Prisma/pool, không chiếm thêm5 LOGIN mỗi server.

## B. Preflight và apply — PASS

Pin project `bcttdqldlvqtmepxhxwz`, PG17 Session Pooler
`aws-1-ap-northeast-1.pooler.supabase.com:5432`, database postgres, verified TLS
CA/hostname cho cả admin/runtime. Dùng ba env ngoài Git hiện có, không in secret,
không thêm admin credential vào ứng dụng.

Library LOGIN admission nguyên trạng PASS. Capture catalog/ACL/default ACL/function
definitions và count/hash21 bảng trong transaction chỉ đọc. Exact SQL hashes và
inverse recovery có trước apply; không sửa hash để khớp cloud.

| Metadata | Fresh baseline | Candidate được audit | Sau recovery |
| --- | --- | --- | --- |
| Tables |21|21|21|
| Policies |44|44|44|
| Column privilege rows |156|156|156|
| Functions |12|16|12|
| Table DELETE grants |13|13|13|
| Sequence rights |0|0|0|

Schema trust dùng nguyên predicate của reviewed verifier trước cloud write và lặp
lại trong apply transaction: PUBLIC CREATE=false, unsafe_path=false, runtime tồn
tại; không có untrusted effective CREATE/INHERIT/SET/ADMIN OPTION path. Không
whitelist hoặc REVOKE quyền platform.

Apply đúng4 functions trong transaction guarded admin. Grantee-targeted metadata
audit full Social PASS trước COMMIT; sau commit independent runtime LOGIN full
Social admission PASS, rồi đóng audit connection trước pool5.
Canonical PG17 khớp exact Local manifest:

| Function | SHA256 |
| --- | --- |
| novely_be06_comments | `123728944a0ba683683ac17d84c95cd8c1c30beb8342bbbd575cc0ef4620f91e` |
| novely_be06_like | `55d478fa55684f27b2986c865501a602a6db417c77454854c0af0edfc3875328` |
| novely_be06_reviews | `b404de4c4028e638a39e7878b338fe44f47fd524fb936fed51dc418373ea4cc2` |
| novely_be06_view | `d9b98ff6c9f856431e6063b3284119b21ff51301684c199fe73c141a59eb9865` |

## C. Live PG17 — chạy từ đầu, dừng ở gate FAIL

**7 nhóm hoàn tất PASS:**

1. Full independent runtime Social admission + data baseline không đổi.
2. Năm SELECT transactions đồng thời; role chỉ5 connections; idle10500ms vẫn giữ5;
   bỏ một socket test-owned rồi full admission lại, readiness false→true; thêm5
   transactions đồng thời sau repair đều thành công.
3. Tám like APIs, duplicate/concurrent readers, legacy trigger counters/daily events.
4. Comments Unicode/BigInt/reply/edit/moderation/tombstone và counters.
5. Reviews unique upsert/self-review/null/bounds/own delete.
6. Guest view/Origin/atomic counters, chapter-overflow rollback.
7. Legacy deeper threads/BigInt/membership/deleted-parent/admin edit denial.

Nhóm tiếp theo `review/profile/top-rated, publication, direct SQL input and actor
boundaries` FAIL với **HTTP500 thay vì404** ở assertion unpublished target. Trước
đó phase đã chạy PUT review và public summary (hai acquisition samples108/118ms),
profile/top-rated, rồi raw SQL no-context denial; denial qua pool.query có thể
loại socket. Phase có replacement admission4360ms và không có transaction callback
sample thứ3. Dữ liệu này phù hợp failure trong repair trước callback request,
không phải chứng cứ role/publication policy bị nới.

Không sửa assertion thành chấp nhận500, không retry mutation hoặc tiếp tục lấy
PASS ở các nhóm sau. Bốn guest views đồng thời/daily overflow, direct counter
denial/rollback nhóm riêng, live temp shadowing và full Auth/avatar regression
**chưa tới — pending**, không coi Local evidence là live PASS. Unknown commit/
negative privilege simulations vẫn là Local evidence đã nghiệm thu trước.

### Diagnostics pool

| Mẫu PG17 | Admission duration |
| --- | --- |
| Cold pool5 |3423,3570,3802,3785,3897ms|
| Replacement trong group lifecycle PASS |3948ms|
| Replacement tại phase publication FAIL |4360ms|

Harness ghi acquisition tới lúc callback được cấp transaction, admission duration,
phase và allowlisted Prisma/SQLSTATE khi framework cung cấp. Failure này không có
Prisma/SQLSTATE trong logger (plain initialization error có thể đến trước Prisma);
không bịa mã lỗi từ status500. Đã bổ sung diagnostics riêng cho initialize failure
để lần chạy sau có phase/duration/reason, không raw SQL/message hoặc credential.

### Blocker bổ sung xác nhận bằng probe Local, không đổi cloud thêm

Sau recovery chạy probe **Local-only**, cùng helper và verifier SQL thực trên
clone21 bảng/restricted LOGIN, delay admission5200ms (dưới deadline6000):

| Điều kiện | Kết quả |
| --- | --- |
| Cold prewarm5, cùng budget hiện có |PASS|
| Mất1 socket khi còn4 idle, initialize repair |FAIL `Database pool admission incomplete`,5004ms|
| Acquisition Prisma / admission deadline |12000 /6000ms, giữ nguyên|
| Sau admission đến muộn |ready=true, nhưng request repair trước đã thất bại|

`pg.Pool.connect` khi còn idle clients xếp checkout vào queue; pending item chuyển
sang tạo socket mới vẫn mang timer5000ms. Vì thế repair có thể hết **queued checkout**
trước khi TCP/TLS + admission (vẫn trong deadline hợp lệ) hoàn tất; maxWait12000
của Prisma không cứu được lỗi phát sinh trước transaction callback.

Probe xác nhận một boundary còn thiếu trong fix5a; timing PG17 phù hợp với nó,
nhưng live trace cũ chưa ghi chính xác exception initialization nên không khẳng
định đã capture nguyên nhân từng HTTP response. Cần xử lý boundary này trước
activation lại, kể cả khi một lần retry tình cờ nhanh hơn và trả200.

**Phương án cần review riêng:** điều chỉnh ordering/repair acquisition trong cùng
pool (ví dụ hold các leases hiện có trước khi mở số socket thiếu để không bọc
new-connection admission trong queued timer5s), coalesce repairs và giữ tổng budget,
max5, full verifier; kiểm Local cả2,7s và5,2s rồi full PG17 suite. Chưa triển khai
phương án này; không tăng timeout hoặc đổi assertion để vượt gate của lượt này.

## D. Cleanup và recovery — PASS

Prefix live `be065be272619eb0a8` được receipt lưu trước fixture; dọn đúng4 users
synthetic và descendants theo marker/ownership. **0 Storage objects** được tạo
(avatar/cover regression chưa chạy), không đụng ảnh manual.

Fingerprint21 bảng khớp baseline sau cleanup. Chạy đúng inverse DROP4 signatures,
không CASCADE/DROP OWNED/broad REVOKE. Library independent runtime admission PASS;
original function definitions/ACL/default ACL và row hashes khớp trước apply.
Không reset sequences/recalc counters/compensate unknown commit; không có unknown
COMMIT outcome trong lượt này. Giữ manual data và genres5/6.

Runtime env **không cutover**: vẫn `supabase-library-staging`, credential/AUTH_SECRET
giữ nguyên; tất cả harness/audit runtime connections đóng trước restart backend.
Final metadata21/44/156/12/13/0 và data **21/21 MATCH**.

Khôi phục Express Library **PID34716**, cold readiness503 trong admission rồi200;
5 concurrent catalog GET qua runtime thật đều200, pg_stat_activity đúng5 runtime
connections. Social route trả503 fail-closed. Đây là smoke Library recovery,
**không** ghi thành Social enablement PASS. Next3000 tiếp tục dừng.

## E. Files và evidence

Thay đổi tracked scope: `backend/staging-prep-tests/social-live.pg17.mjs` (options,
compile trước cloud, pool lifecycle tests và diagnostics) + báo cáo này.
Không sửa runtime helper, verifier, SQL access/recovery, grants hoặc legacy triggers.
Syntax/compile/scoped lint/git diff --check PASS.

Receipts/scripts tạm mới tại ignored `backend/.local/social-staging-retest/`:
`preflight.json`, `catalog-before.json`, `apply.json`, `live.json`, `recovery.json`,
`repair-boundary-local.json`, `final-state.json`, `stopped-servers.json`, Express PID/
logs. Thư mục cũ `backend/.local/social-staging/` và các báo cáo BE06.5/5a không đổi.
Không có secrets/row data trong Git hoặc báo cáo; chỉ metadata/hash/test diagnostics.

**BE06.5b chưa đạt; Social chưa enable.** Cần fix boundary repair đã nêu và review
trước một lần activation/full acceptance mới. Không commit/push/merge.

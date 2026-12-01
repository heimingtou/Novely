# BE06.5c — Pool Repair Boundary & Root Cause Fix

Ngày 30/11/2026, branch `feature/social-interaction`.
**PASS Local và probe chỉ đọc PG17 Library. Chưa activation Social.**
Đã đọc BE06.5b, receipts preflight/apply/live/recovery/final-state, admission/
acquisition diagnostics và Local boundary probe; giữ nguyên evidence BE06.5/5b.
Không đổi env, SQL access/recovery, schema/quyền/platform, verifiers/fingerprints,
17 API business logic, Frontend, Production hoặc Vercel. Chưa commit/push/merge.

## 1. Phân biệt lỗi nghiệp vụ với lỗi acquisition

API được xác định từ source assertion và tái hiện là
**PUT `/api/v1/novels/:novelId/reviews/me`** sau khi novel unpublish, trong test
`review/profile/top-rated, publication, direct SQL input and actor boundaries`.
Không phải request view ở nhóm sau. Source kiểm PUT404 trước DELETE review cũ và
POST view404. Trace cloud5b có hai callbacks trước raw denial và không có callback
thứ3; raw HTTP failure chưa capture được exception stack/code, nên không gán
ngược một Prisma/SQLSTATE cụ thể cho cloud500 lịch sử.

Đã chạy đúng chuỗi trên database chuyển tiếp Local/restricted LOGIN:

1. Review PUT rating5/content3000 code points200; oversize3001 trả400.
2. Profile reviews, review summary và Homepage top-rated đọc thành công.
3. Raw `pool.query(SELECT novely_be06_like(...,'put'))` không actor bị SQLSTATE
   **P0001 / UNAUTHORIZED**. Đây là exception SQL của test security.
4. Admin fixture unpublish đúng novel synthetic.
5. PUT review cần404; so sánh initializer lịch sử và initializer mới, giữ cùng
   full verifier SQL Local + admission delay5200ms, budgets không đổi.

| Nhánh kiểm chứng | Transaction phase / mã lỗi | HTTP |
| --- | --- | --- |
| Initializer lịch sử borrow5 leases | Repair fail khoảng5s, **chưa vào callback**; Node pool error, không Prisma code/SQLSTATE riêng cho acquisition này |500 INTERNAL_ERROR|
| Acquisition thành công, novel unpublished | Callback đã chạy; Prisma **P2010**, SQLSTATE **P0001**, function NOT_FOUND; rollback |404 NOT_FOUND|
| Raw denial → repair mới → PUT unpublished | Chỉ admit socket thiếu, rồi callback business chạy/rollback như trên |404 NOT_FOUND|
| Admission thật thất bại | Typed DATABASE_ADMISSION_FAILED, không bắt đầu nghiệp vụ |503 DATABASE_UNAVAILABLE|

Trace có phase/timestamps, driver client processID, pool connect/acquire/release/
remove/error, HTTP method/path/status, transaction callback/error và allowlisted
Prisma/SQLSTATE; không raw SQL/credential/cookie. Lưu ignored
`backend/.local/pool-repair/local-trace.json`.

**Hai nguyên nhân không bị đánh đồng:** mapping NOT_FOUND trong Social service
đã đúng. Exception nghiệp vụ trong Prisma transaction rollback và release bình
thường, repeated404 không thêm admission hoặc remove socket. Raw pool.query lỗi
thì khác: pg-pool gọi `client.release(err)` kể cả SQL P0001, socket bị loại. Sau đó
initializer cũ thất bại trước khi API có thể đánh giá visibility. Không sửa Social
service/repository/router hoặc nới status assertion.

## 2. Root cause vòng đời pool và lựa chọn sửa

Đối chiếu source cài: pg8.23.1, pg-pool3.14.0, Prisma/client/adapter-pg7.10.1.
`pg-pool/index.js`: `query` release(err); `_release` loại socket lỗi; `connect`
ưu tiên idle/queue; pending checkout giữ timer5000ms cả khi `_pulseQueue` chuyển
nó sang tạo socket mới. Direct newClient xóa timer TCP/TLS khi kết nối xong,
trước onConnect; onConnect vẫn gate bắt buộc trước adapter nhận lease.

Initializer cũ luôn gọi5 pool.connect đồng thời và giữ toàn bộ leases tới khi
allSettled. Khi thiếu1 nhưng còn4 idle:4 healthy leases bị giữ nhiều giây, request
thứ5 mang timer queued checkout5s vào admission6s. Admission5200ms hợp lệ ở cold
startup vẫn làm repair fail5000ms; Prisma maxWait12000 không cứu được lỗi trước
transaction callback. Nó còn tạo contention không cần thiết với healthy capacity.

**Bản sửa nhỏ trong admitted-pool.js, vẫn một pg.Pool:**

- Borrow tạm **chỉ idle leases** để drain nhánh ưu tiên idle của pg. Không lấy
  lease của transaction đang chạy. Khi idle=0, mở đúng số thiếu
  `max - pool.totalCount` bằng public pool.connect, đi vào direct new-client path.
- Ngay sau khi khởi động các connect promises, trả healthy leases, **trước await
  admission**. Socket mới cũng release sau admission; không giữ4 healthy sockets
  trong5–6s. Cold pool rỗng vẫn mở5 song song, không mở tuần tự hoặc pool thứ2.
- Giữ một initialization/repair promise coalesced. Nếu adapter đã mở socket khác,
  chờ capacity trong cùng deadline; không tạo thêm quá max hoặc retry SQL work.
- Full verifier của profile vẫn chạy cho mọi socket mới. Không nuốt raw SQL error
  để giữ socket đáng lẽ phải loại, không sửa pg/adapter-pg, không bỏ admission.
- Nếu admission/repair fail, sinh typed infrastructure error
  `DATABASE_ADMISSION_FAILED`, giữ cause cho kiểm tra mã, map riêng503. Startup
  giữ typed classification. Không biến mọi Error thành503 hoặc sửa business404.

`getPrisma` vẫn chờ repair trước trả singleton; readiness vẫn false khi capacity/
admission chưa đủ. Shutdown và reinitialize giữ nguyên ownership pool, không bỏ
pool cũ để tạo thêm pool khi repair fail.

## 3. Deadline nhất quán, không tăng timeout

| Giới hạn | Sau fix |
| --- | --- |
| Pool max/min; LOGIN limit |5/5; limit5 không ALTER ROLE|
| TCP/TLS; queued checkout |5000ms, giữ nguyên|
| Admission trên mỗi socket |tối đa6000ms, giữ nguyên|
| Tổng initialization/repair |budget12000ms đã có; admission bị cắt theo phần budget còn lại|
| Prisma acquisition maxWait |12000ms đã có|
| Execution timeout |5000ms, giữ nguyên|
| SQL statement/readiness budgets |giữ nguyên|

Không đơn giản nâng timer5s lên12s. Sửa thứ tự lease để new admission không bị
timer queued checkout không phù hợp bao ngoài. Nếu giai đoạn trước đã tiêu budget,
deadline admission lấy min(6000, remaining), không cộng dồn thời gian chờ. Partial
failure trả healthy leases; fail-closed, không retry mutation hoặc compensate khi
unknown commit.

## 4. Local regression — PASS

- **16/16**: `pool-admission.test.js` + `pool-repair.test.js` (có parent suite).
  Bao old P2028 reproduction, exact old500/new404 sequence, repeated business
  rollback, raw denials/replacements với delay5200ms, busy transaction vẫn SELECT
  trong khi repair, cold5 concurrency, idle10500ms, saturation bounded5s, full
  verifier rejection/deadline, guest views count đúng5 và unknown commit chỉ thêm1,
  shutdown0 connections rồi reinitialize trong limit.
- **187/187** regression Auth/User/Novel/Library/Social/security/config/readiness
  liên quan. Không chạy lại toàn Foundation migration/reconciliation/browser.
- **26/26** error-mapping/transaction/repository regression, gồm infrastructure503
  mới, ordinary/programming errors vẫn500, không suy code từ message.
- Scoped lint/syntax/git diff --check PASS. Local clone/LOGIN và fixture được
  cleanup trong finally; source metadata giữ nguyên. Admin chỉ bootstrap/tamper
  fixture Local, HTTP runtime là restricted LOGIN thực, không fake verifier PASS.

```powershell
node --test --test-concurrency=1 backend/social-tests/pool-repair.test.js backend/social-tests/pool-admission.test.js
node --test backend/tests/database-errors.test.js backend/tests/repository-transaction.test.js
```

Các metadata tests là verifier SQL thực của Local; không gọi chúng là full TLS/
PG17 admission. Bằng chứng PG17 được tách ở mục sau.

## 5. Read-only PG17 Library probe — PASS 5/5 nhóm

Chỉ sau Local PASS: dừng đúng Express Staging theo command line/port, không kill
toàn Node. Dùng credential ngoài Git hiện có, pin project
`bcttdqldlvqtmepxhxwz`, PG17 Session Pooler/TLS CA+hostname, runtime
`novely_auth_staging`, mode **supabase-library-staging**. Một pool max5, full
`verifyLibraryStaging` cho mọi socket; admin audit riêng không chiếm LOGIN runtime.
Không apply Social SQL, không sửa env/schema/grants/data hoặc quyền platform.

Probe `backend/staging-prep-tests/library-pool-readonly.pg17.mjs` chỉ SELECT và
READ ONLY transactions; SQL exception dùng SELECT1/0 (22012), không tạo function
P0001 trên cloud chỉ để test. Các nhóm PASS:

1. Cold full Library admission và đúng5 runtime LOGIN connections.
2. Năm transactions chỉ đọc đồng thời, idle10500ms và concurrency sau idle.
3. Ba vòng lỗi SQL trong Prisma rollback vẫn giữ sockets; raw pool.query error
   loại socket rồi repair/full admission/readiness false→true,5 transactions PASS.
4. Repair trong khi connection khác giữ READ ONLY transaction; healthy queries
   tiếp tục, không bị giữ leases đợi admission.
5. Count/hash **21/21 bảng MATCH**, catalog/verified security metadata không đổi.

Source cuối được probe lại sau rà soát deadline tổng: admission **2071–2411ms**,
ba repair **3425/2971/3025ms** (bao connect/TLS/admission). Lưu phase/pool events/
timestamps/PID/codes; không đọc/in row data. `connectionsClosed=true` trước restart.
Probe không chứng minh API404 Social trên PG17 vì Social functions cố ý không tồn
tại ở Library baseline; semantics404 đã kiểm bằng exact Local reproduction.

## 6. Bàn giao và files

Khôi phục Express **Library PID25144**, env không đổi. Cold readiness503 trong
initialization rồi200; health200;5 concurrent public catalog GET đều200. Không
mở audit runtime pool thứ2 khi backend đã giữ5 LOGIN. Next không bị thay đổi.
Social vẫn chưa enable; không tự activation lại.

Files BE06.5c:

- `backend/src/database/admitted-pool.js`: repair chỉ thiếu slots, release healthy
  sớm, bounded remaining deadline, typed infrastructure error.
- `backend/src/database/prisma.js`: giữ typed classification khi startup fail.
- `backend/src/shared/errors/database-error.js`, `backend/tests/database-errors.test.js`:
  admission failure503 riêng, không sửa business logic.
- `backend/novel-tests/helpers/local.js`: optional getClient/logger để trace đúng
  lifecycle trong fixture, mặc định cũ giữ nguyên.
- Thêm `backend/social-tests/pool-repair.test.js` và
  `backend/staging-prep-tests/library-pool-readonly.pg17.mjs`.
- Báo cáo này. `social-live.pg17.mjs` đã modified và báo cáo BE06.5b đã untracked
  từ đầu lượt, giữ nguyên thay đổi trước. `Microsoft/` không đụng tới.

Receipts mới ignored `backend/.local/pool-repair/`: `local-trace.json`,
`pg17-readonly.json` (source cuối), `pg17-readonly-initial.json` (lượt probe đầu),
`stopped-servers.json`, `final-health.json`, Express PID/logs. Hai thư mục/evidence
activation thất bại trước không ghi đè; không secret trong Git/báo cáo.

Giới hạn: lịch sử cloud500 không có exception đầy đủ để truy hồi; nguyên nhân
mechanism đã xác minh bằng exact Local chain và read-only PG17 error/repair.
Full Social activation/live17 APIs vẫn cần lượt riêng được phê duyệt. Slow network/
admission vượt budget hoặc pool saturation vẫn fail-closed; không hứa mọi request
thành công hoặc tự replay khi kết quả commit chưa rõ. Chưa commit/push/merge.

# BE06.5a — Pool & Admission Lifecycle Fix

Ngày 30/11/2026, branch `feature/social-interaction`.
**PASS Local; chưa activation hoặc kiểm thử lại Staging.** Giữ nguyên
[báo cáo BE06.5 thất bại](be06-5-social-interaction-staging-acceptance.md) và các
receipts ignored làm evidence lịch sử. Không đổi env, SQL access/recovery,
schema/quyền/function fingerprints, Frontend, Production hoặc Vercel; chưa Git
commit/push/merge. Không restart server Staging đang chạy.

## 1. Root cause theo source đang cài

Đã đối chiếu `backend/src/database/{prisma,transaction}.js`,
`backend/src/config/database.js`, health repository/service và packages thực tế:

| Package | Phiên bản cài |
| --- | --- |
| pg |8.23.1|
| pg-pool |3.14.0|
| @prisma/client |7.10.1|
| @prisma/adapter-pg |7.10.1|

Nguồn chính xác là `backend/node_modules/pg-pool/index.js` (`connect`, `newClient`,
`_afterConnect`, `_acquireClient`, `_release`), adapter-pg `dist/index.mjs`
(`startTransaction`) và client `runtime/client.mjs` (transaction manager).
Không suy hành vi phiên bản khác hoặc dùng tài liệu internet thay source cài đặt.

1. Singleton `runtimePromise` tạo pool/Prisma lazy ở lần truy cập đầu; import app
   và liveness không mở connection. Trước sửa, chỉ `pool.connect()` một lần rồi
   release trước khi trả Prisma. `min:1` không tự tạo hoặc pre-admit đủ pool.
2. `pg` chờ **toàn bộ** async `onConnect` trước `_afterConnect`/lease cho adapter.
   Khi hook reject, pg-pool loại client và đóng socket; không được bỏ hook để tránh delay.
3. Adapter-pg `startTransaction` chờ `pool.connect()`, gắn handlers, gửi BEGIN/
   isolation setup rồi mới trả transaction. Prisma transaction manager đua chính
   promise này với `maxWait`; callback nghiệp vụ chưa bắt đầu khi acquisition hết hạn.
4. Prisma execution `timeout` là budget sau transaction start thành công; advisory
   lock chờ bên trong callback/SQL thuộc phần execution, không phải cold acquisition.
   `P2028` có thể biểu diễn nhiều lỗi lifecycle: không suy phase chỉ từ mã lỗi.
   Probe BE06.5 chỉ SELECT1 và Local reproduction đếm callback đã chứng minh lỗi
   acquisition trước callback, không có advisory lock để gây contention.
5. `pg.connectionTimeoutMillis` có **hai nhánh**: queued checkout có timer5s
   bao cả thời gian hook nếu pending item được chuyển sang tạo socket; direct
   `newClient` dùng timer TCP/TLS5s, xóa timer khi kết nối xong **trước** async hook.
   Vì vậy trước sửa hook ở direct branch không có overall admission deadline.
   Deadline khác nhau đua nhau; không cộng mọi timeout vào một request SLA duy nhất.

Receipt `backend/.local/social-staging/pool-diagnostic.json` cho thấy admission
2143–2700ms; ba transaction SELECT đồng thời hết maxWait2000 ở2162–2164ms.
Local tái hiện bằng delay2700ms **cộng verifier SQL thực**: cấu hình một socket
warm + maxWait2000 sinh P2028, không chạy đủ5 callbacks. Đây là capacity/lifecycle
bug đã xác nhận. HTTP error code của lần fail view cloud cũ chưa được capture;
không gán ngược mọi failed response cũ cho một exception cụ thể.

### Pool trong live harness

Harness BE06.5 có **một** pg.Pool runtime max4 và một Prisma adapter external-pool;
nhiều HTTP app/server trong test cùng trỏ vào Prisma đó, không tạo pool mỗi server.
Admin audit/bootstrap dùng `postgres`, không phải runtime role. Independent runtime
audit connection ở apply đã đóng trước live. Số `admittedConnections:12` là số
**cộng dồn** qua replacement/idle, không phải12 LOGIN đồng thời. Max4/min1 cùng
idle timeout10s khiến warm capacity có thể giảm lại sau prewarm ban đầu.

Harness nay dùng cùng pool helper/budget như runtime, max5, bind cùng Prisma;
không có pool thứ2 hoặc runtime role mới. Chỉ sửa source harness, **không chạy**
harness hoặc đọc env cloud trong BE06.5a.

## 2. Minimal fix

Thêm helper nhỏ [`admitted-pool.js`](../backend/src/database/admitted-pool.js),
vẫn dùng pg.Pool hiện có, không thêm scheduler/framework/dependency:

- Chỉ các profile **Staging Auth/Novel/Library/Social** dùng lifecycle mới.
  Production Foundation `supabase` và Local giữ behavior/budget cũ.
- `min=max=5`, max pool và LOGIN limit không tăng. Prewarm giữ đồng thời5 leases
  tới khi tất cả settled rồi mới release; không connect/release tuần tự rồi vô
  tình reuse cùng một socket5 lần. Initialization/repair coalesce một promise.
- Mỗi socket mới/replacement vẫn chạy đúng full verifier của profile qua onConnect,
  thêm deadline6s. Không có shortcut/fake PASS, không sửa TLS/schema trust/ACL/RLS/
  fingerprint checks. Deadline/rejection để pg đóng socket, không lease cho Prisma.
- Theo dõi admitted sockets bằng public pg events. `remove` có thể đến sau callback
  `client.end`; vì vậy invalidate ngay `release(error)`/idle error và kiểm cả
  `totalCount`, không báo ready trên một socket đang chết.
- getPrisma chờ initial prewarm và repair khi capacity mất trước khi trả singleton
  client. Repair thất bại giữ pool đó fail-closed, không vứt singleton rồi leak pool
  cũ. Chỉ reconnect/re-admit, **không replay callback hoặc mutation**.
- Budget gắn với client Staging bằng WeakMap; runner dùng budget đó. Prisma defaults
  cũng nhận cùng acquisition budget để bao đường `$transaction` trực tiếp của Writer
  statistics; explicit options như readiness vẫn được giữ ưu tiên.
- Readiness cần đủ5 admitted sockets, rồi probe read-only thành công và recheck
  capacity. Cold init/repair/rejection/saturation không được báo xanh sớm. Outer
  readiness deadline2s vẫn trả503 khi đang init, probe pending được coalesce;
  không khởi tạo pool khác chỉ vì HTTP probe timeout.

## 3. Budget trước/sau

| Budget | Trước | Sau, chỉ Staging |
| --- | --- | --- |
| Pool max / role LOGIN limit |5 /5|5 /5, không ALTER ROLE|
| Pool min / prewarm |1 /1|5 /5|
| Idle timeout |10000ms|10000ms; min giữ admitted capacity, không tự evict dưới5|
| TCP/TLS / queued checkout |5000ms|5000ms|
| Async admission |Chưa có overall deadline riêng|6000ms fail-closed|
| Prisma acquisition maxWait |2000ms|12000ms|
| Transaction execution timeout |5000ms|5000ms|
| SQL statement timeout |15000ms Staging|15000ms|
| Readiness outer / maxWait / execution / SQL |2000 /1000 /1500 /1000ms|Giữ nguyên|

Admission6s là headroom trên observed2,1–2,7s; acquisition12s = TCP/TLS cap5s +
admission cap6s +1s setup/headroom cho nhánh direct replacement và race sau getPrisma.
Queued checkout vẫn có thể fail sớm ở5s, không phải mọi request được đợi12s.
Prewarm/repair diễn ra trước interactive transaction nên cold-start chính không
ăn execution budget. Không tăng execution/statement timeout để che khóa chờ.
SQL đang chạy có giới hạn server riêng; không hứa mọi cancellation cắt socket/SQL
ngay tại đúng millisecond timeout của Prisma.

## 4. Kiểm thử Local thực tế

[`pool-admission.test.js`](../backend/social-tests/pool-admission.test.js) dùng
database chuyển tiếp disposable21 bảng và restricted LOGIN NOSUPERUSER/NOBYPASSRLS.
Delayed hook vẫn chạy `verifySocialPrivileges` thực trên functions/ACL/schema trust
Local, không trả PASS giả. Full Supabase identity/TLS/PG17 verifier không thể coi
là đã chạy trên Local PG; runtime production code luôn gọi verifier thật đã có.

**11/11 PASS** (bao gồm parent suite):

- Tái hiện old one-warm P2028 với delay2700ms.
- Cold init +5 concurrent transactions PASS, chỉ5 admissions; readiness false
  trước init, true sau đủ capacity và read-only query.
- Idle10500ms vẫn giữ5 sockets, không thêm admission; pg_stat_activity đúng5 LOGIN.
- Giữ cả5 leases: checkout fail khoảng5s, callback không chạy, không retry.
- Đường Writer-style direct transaction chờ lease2500ms thành công với acquisition
  default mới; execution timeout cấu hình vẫn5000ms.
- Lost socket: readiness false ngay,5 transactions chờ một repair/admission thực
  khoảng2,9s rồi PASS; không tăng pool max.
- Admission rejection qua **PUBLIC EXECUTE tamper chỉ trong clone Local** được
  verifier thật từ chối; callback không chạy. Hoàn tác test grant rồi mới repair.
- Stalled hook7s bị deadline6s chặn; test giữ các sockets khác để phân biệt direct
  admission6s với queued-checkout5s. Connection muộn không được lease; repair sau
  fixture khôi phục đúng PASS. Không nới assertion vì timeout khác.
-5 guest HTTP views đồng thời đều200, counters đúng5; mô phỏng ACK loss sau commit
  trả COMMIT_OUTCOME_UNKNOWN, counter chỉ tăng thêm1 thành6, không retry.
- Shutdown pool về0 sockets; pg_stat_activity role về0 trước reinitialize, sau đó
  mở lại5 sockets trong cùng limit. Fixture finally đóng servers/Prisma/pools, drop
  đúng Local DB/role, source metadata không đổi.

Regression liên quan **187/187 PASS**, không skip: BE03 Auth/User, BE04 Novel/Writer,
BE05 Library/CAS/privacy/FK, Social/security, readiness/database-config unit tests
và Auth/Novel admission compatibility. Không chạy toàn bộ Foundation migration/
reconciliation suite hoặc browser/remote activation.

```powershell
node --test --test-concurrency=1 backend/social-tests/pool-admission.test.js
node --test --test-concurrency=1 backend/auth-tests/*.test.js backend/user-tests/*.test.js backend/novel-tests/*.test.js backend/library-tests/*.test.js backend/social-tests/social.test.js backend/social-tests/schema-trust.test.js backend/social-tests/admission.test.js backend/staging-prep-tests/admission-mode.test.js backend/staging-prep-tests/novel-admission.test.js backend/tests/readiness.test.js backend/tests/database.test.js
```

Scoped ESLint, syntax và git diff --check PASS. Sửa assertion min1→5 ở các config
tests tương ứng. Một assertion readiness cũ từ Foundation yêu cầu POST `/library`
trả404 đã lỗi thời từ BE05: mount disabled thực tế trả503 trước DB access. Test
nay assert chính xác503 + `LIBRARY_NOT_ENABLED`, các fixture/health write routes
vẫn404; không đổi API behavior hoặc chấp nhận tập status rộng để PASS.

## 5. Files và giới hạn

- Thêm `backend/src/database/admitted-pool.js`, `backend/social-tests/pool-admission.test.js`.
- Sửa runtime `backend/src/database/prisma.js`, `transaction.js`,
  `backend/src/config/database.js`, `backend/src/modules/health/health.repository.js`.
- Cập nhật pool lifecycle trong `backend/staging-prep-tests/social-live.pg17.mjs`
  (artifact BE06.5 đã có untracked đầu lượt); không chạy lại cloud.
- Tests config/readiness: `backend/library-tests/admission.test.js`,
  `backend/staging-prep-tests/{admission-mode,novel-admission}.test.js`,
  `backend/tests/readiness.test.js`; thêm báo cáo này.
- Giữ nguyên báo cáo BE06.5 thất bại, SQL access/recovery, all verifier bodies,
  manifests/functions/RLS/grants. `Microsoft/` untracked có trước giữ nguyên.

Không có kết quả PG17/live sau fix; BE06.5 vẫn chưa nghiệm thu/enable Social.
Staging env vẫn Library theo recovery trước, không đọc/ghi lại các env này hoặc
restart server trong lượt này. Cần lần activation/retest được duyệt riêng.

Giữ5 admitted connections là chi phí cố định tới LOGIN budget5 của một backend
instance: không chạy nhiều instances/harness cùng role song song vượt limit.
Network/platform chậm hơn budget vẫn fail-closed; không bảo đảm mọi burst thành
công khi pool bão hòa hoặc mất kết nối. Readiness có thể503 trong cold-start/
repair/saturation. Không có mutation retry/offline queue hay thay đổi semantics
unknown commit; không có background reconnect framework mới.

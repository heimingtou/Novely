# BE03.5a — Chuẩn bị tích hợp Auth/User

Ngày 29/11/2026. Branch `feature/auth-user`, HEAD đầu lượt `5f70b14` (BE03.4).
Tracked tree ban đầu sạch, cache Microsoft có sẵn giữ nguyên. Tiếp tục
[hợp đồng BE03.1](be03-1-auth-user-contract.md) và
[nghiệm thu BE03.4](be03-4-user-profile-write-acceptance.md), không viết lại API.

## Kết quả

| Bộ kiểm tra | PASS | FAIL | Phạm vi |
| --- | ---: | ---: | --- |
| `npm.cmd run test:integration-prep --prefix backend` | 17 | 0 | 11 role/RLS và 6 adapter Storage, tính cả bài tổng |
| `npm.cmd run test:auth --prefix backend` | 20 | 0 | Regression cần thiết do sửa INSERT đăng ký/context/unique metadata |
| `npm.cmd run test:user-write --prefix backend` | 17 | 0 | Regression locks, avatar cleanup, profile/follow/counters |

Không chạy Foundation hoặc bộ không liên quan. Test mới dùng PostgreSQL Local và
HTTP intercept; không gọi Storage/cloud Staging/Production. Không browser test.
Node cảnh báo MODULE_TYPELESS_PACKAGE_JSON khi Auth test import token Next như trước,
không ảnh hưởng PASS và không sửa package/source Next để tắt cảnh báo.

**Phần triển khai/kiểm chứng Local đã PASS. Browser integration Staging còn blocker
credential và phê duyệt cấu hình/quyền; chưa đủ điều kiện BE03.5b hoặc Production.**

## 1. Native Supabase Storage adapter

[Adapter](../backend/src/modules/users/supabase-avatar-storage.js) dùng fetch native,
được nối vào createApp/startup qua config server-only; DI avatarStorage vẫn dùng được.

- Thiếu một trong ba setting → adapter fail closed 503 STORAGE_UNAVAILABLE.
- `SUPABASE_STORAGE_PROJECT_REF` phải là ref 20 chữ thường;
  `SUPABASE_STORAGE_URL` phải đúng `https://<ref>.supabase.co`, không path/port/query.
  Từ chối ref Production `sctbtzvlzrhrhqveceln` trong giai đoạn chuẩn bị này.
- `SUPABASE_STORAGE_SECRET_KEY` chỉ nhận modern sb_secret server key; không tự lấy
  NEXT_PUBLIC_* hoặc env Next. Không hỗ trợ legacy service_role JWT trong adapter này.
- Header apikey, không đặt sb_secret trong Bearer, theo
  [hướng dẫn Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys).
  POST `/storage/v1/object/avatars/<actor>/<uuid>.ext`, x-upsert:false; DELETE
  `/storage/v1/object/avatars` với prefixes chứa đúng một key.
  Request shape đối chiếu StorageFileApi của SDK Supabase đã cài; không import SDK/dependency mới.
- Bucket cố định avatars, actor positive int PostgreSQL, UUID v4 canonical, extension
  khớp MIME/magic bytes, bytes >0 và ≤2 MiB. Không tin response URL/key từ provider.
- Cleanup chỉ nhận đúng canonical project origin/public bucket/actor UUID; bỏ qua
  URL ngoài, bucket khác, query/hash, encoding/traversal hoặc actor khác.
- HTTPS mặc định xác minh TLS; từ chối NODE_TLS_REJECT_UNAUTHORIZED=0. Redirect:error,
  timeout 10 giây, không retry. Provider error payload không đưa ra client/log.

HTTP giả lập kiểm tra upload/cleanup, cấu hình thiếu/sai/Production, key/bucket/actor/
magic/size, 403/network/redirect/timeout, thông báo an toàn và số lần thực thi. Có test
HTTP endpoint → Prisma role hạn chế → adapter thật với fetch giả, không chỉ test interface.

An toàn BE03.4 được giữ: rollback chắc chắn dọn ảnh mới, commit chưa xác định giữ ảnh,
không retry; cleanup lỗi sau commit không đảo kết quả DB. **Adapter cấu hình mới mặc
định giữ ảnh cũ** để an toàn khi Next writer chưa chuyển đổi. Chỉ bật
`SUPABASE_STORAGE_DELETE_OLD=exclusive-writers` sau review phối hợp tất cả writer.
Rollback ảnh mới vẫn cleanup khi flag này tắt. Không có durable cleanup queue; ảnh
dư do upload/commit/cleanup mất acknowledgement cần đối soát inventory/DB riêng.

Chưa dùng credential thật hay kiểm chứng bucket/RLS Storage cloud. Server secret là
credential quyền cao, chỉ giữ server-side; role PostgreSQL dưới đây không thay thế
authorization của Storage. Không có production enablement trong lượt này.

## 2. Role giới hạn, RLS và các lỗi được sửa

[Helper Local](../backend/integration-prep-tests/helpers/limited-local.js) guard đích
127.0.0.1:5432/novely_restore_test trước mọi setup. Tạo database tạm
`novely_be035a_<random>` từ template0 và role LOGIN cùng prefix với mật khẩu ngẫu nhiên
trong bộ nhớ. Không lưu credential role tạm ra file/Git/log.

Chỉ setup/cleanup dùng quyền quản trị. Bằng chứng ứng dụng dùng kết nối LOGIN riêng:
NOSUPERUSER, NOBYPASSRLS, NOINHERIT, NOCREATEDB, NOCREATEROLE, NOREPLICATION, không
membership/ownership. Không dùng SET ROLE từ phiên superuser để thay bằng chứng LOGIN.

Copy **metadata, không data**, của users/profiles/follows và trigger invoker hiện có
vào database tạm; giữ column/default/check/PK/unique/FK. Không sửa schema nghiệp vụ
nguồn hoặc biến trigger thành SECURITY DEFINER. Bật ENABLE + FORCE RLS và policies
chỉ trong database tạm; revoke PUBLIC object/schema privileges ở database tạm.
Cuối test drop database/role, kiểm tra không còn và fingerprint metadata nguồn giữ nguyên.
Audit cuối xác nhận 0 database/0 role tạm còn lại; role tạm cũng không thừa hưởng
DML trên ba bảng nguồn qua PUBLIC. PostgreSQL Local thực tế là **18.3** (180003),
khác Staging PG17.12 trong báo cáo cũ; cần kiểm chứng lại trên PG17 Staging sau khi
có credential/quyền được duyệt, không suy diễn Local PASS thành Staging PASS.

### Phát hiện thực tế và thay đổi code

1. Prisma user.create materialize static defaults: INSERT ban đầu chứa level,
   created_at/updated_at, email_verified, role và counters, dù data whitelist chỉ có
   ba field. Role giới hạn đúng ba cột trả permission denied; **không mở grants đó**.
   Registration chuyển sang Prisma `$queryRaw` parameterized INSERT chỉ
   username/email/password_hash, RETURNING user_id/username/role; default/identity
   thuộc database. Vẫn cùng transaction với profile. Unique metadata chấp nhận thêm
   P2010/23505 có cấu trúc, không parse message SQL; regression duplicate/race/rollback PASS.
2. Profile INSERT đăng ký cần actor ID vừa được DB cấp. Context `novely.actor_id`
   đặt transaction-local sau INSERT; write khác lấy ID từ session đã verify/đọc DB.
   Context reset sau commit/rollback, đã kiểm tra trên nhiều connection trong pool.
3. SELECT FOR UPDATE áp dụng UPDATE RLS: owner-only policy lọc target người khác.
   Test xác nhận query khóa hai ID chỉ trả actor. Không mở foreign UPDATE policy để
   làm lock PASS. Follow chuyển sang `pg_advisory_xact_lock(3505,id)` theo ID tăng dần,
   row lock actor và SELECT existence target; profile vẫn row lock actor. FK bảo vệ
   target bị xóa cạnh tranh, P2003 trả NOT_FOUND. Trigger counters vẫn invoker.
4. Prisma follows.create gửi created_at explicit. Allowlist INSERT thêm **đúng cột
   created_at**, không GRANT ALL hay mở cột định danh/role/counters của users.

### Allowlist và RLS đã kiểm chứng

| Đối tượng | Quyền role tạm |
| --- | --- |
| Database/schema | CONNECT database tạm, USAGE public; không CREATE/TEMP |
| users SELECT | user_id, username, email, password_hash, role, level, created_at, count_following, count_follower |
| users INSERT | username, email, password_hash; không INSERT role/counters/default quản trị |
| users UPDATE | username, email, updated_at, count_following, count_follower |
| profiles SELECT/INSERT | user_id, avatar, bio, birthday, gender, phone_number, fb_link |
| profiles UPDATE | avatar, bio, birthday, gender, phone_number, fb_link; không user_id/DELETE |
| follows SELECT/INSERT | follower_id, follow_id, created_at; có DELETE, không UPDATE/TRUNCATE |
| Sequence/function | Không thêm sequence grant; identity INSERT vẫn PASS, nextval trực tiếp bị từ chối. Không EXECUTE trigger function trực tiếp, trigger vẫn chạy |

Users INSERT policy chỉ reader/defaults an toàn. Profiles INSERT/UPDATE và follows
INSERT/DELETE theo actor transaction. Users UPDATE USING chỉ actor hoặc trigger depth>0;
WITH CHECK cho trigger counter, còn direct owner update phải giữ counters bằng giá trị
đang lưu (subquery SELECT dưới read policy). Vì vậy cập nhật counters trực tiếp của
chính mình cũng bị từ chối, không chỉ chặn target. UPDATE role/hash bị column grants chặn.

Allow tests: registration/login/me, profile/upsert, duplicate rollback, avatar write,
owner row-lock contention, follow/unfollow, reciprocal/concurrent toggles và counters.
Deny tests: foreign username/profile UPSERT, forged follower_id, DELETE follow của
người khác, UPDATE role/hash/counters, INSERT role, DDL/CREATE ROLE/SET ROLE postgres,
TRUNCATE/DELETE users, UPDATE follows, DELETE profiles, direct trigger call/nextval.

**Ranh giới bằng chứng:** đây là bộ candidate grants/policies Local cho ba bảng
Auth/write. Không áp dụng tự động lên Staging/Production hoặc thay admission Foundation.
Chưa kiểm chứng SELECT novels/reviews và toàn bộ 21 bảng dưới role này. Read policy
cho backend đọc users/profiles (login cần hash); private DTO vẫn do Express whitelist.
RLS context là cơ chế cho **backend tin cậy**, không chống người đã nắm SQL credential
và tự SET custom GUC. Không đưa SQL credential cho browser. Trigger-depth exception
chỉ an toàn với allowlist/trigger hiện có đã kiểm tra: không cho role CREATE/TRIGGER/
function write hoặc DML ngoài phạm vi; phải review lại nếu thay trigger/grants.

## 3. Audit Staging và credential

Thông tin BE02.4 lưu và nhóm trưởng cung cấp khớp:
novely-staging `bcttdqldlvqtmepxhxwz`, Session Pooler
`aws-1-ap-northeast-1.pooler.supabase.com:5432`, database postgres,
CA `D:\prod-ca-2021.crt` (file còn tồn tại). Báo cáo
[Staging BE02.4](supabase-staging-verification.md) ghi 21 bảng/synthetic fixture/smoke
PASS ngày 27/11. **Đó là bằng chứng lịch sử**, chưa xác minh live Staging trong lượt này.

Audit chỉ đọc file và tên biến, không xuất secret:

| Vị trí | Kết luận |
| --- | --- |
| `backend/.local/staging/config.json` | Ref/host/port/role metadata và hash function; không chứa credential |
| `backend/.local/staging/` receipts/logs | Kết quả aggregate BE02.4, không phải env runtime tái sử dụng |
| `backend/scripts/staging.ps1` | Nhập secret vào Process env, finally khôi phục/xóa; không persist file |
| Process env hiện tại | Không có bộ NOVELY_STAGING_DB_PASSWORD/SERVICE_KEY/PUBLIC_KEY |
| `C:\Users\ADMIN\Downloads\.env` | URL và API keys/AUTH_SECRET thuộc Production; không dùng browser test |
| `C:\Novely_Backups\novely-backend-runtime.env` | Đối chiếu metadata dưới quyền đọc phù hợp: project Production, role novely_backend; giữ nguyên, không dùng Staging |
| Các file ignored/env và `C:\Novely_Backups` | Không tìm thấy env Staging; backup dump/restore không được dùng làm nguồn credential. supabase-audit.txt không có assignment các biến credential Staging được tìm |
| `backend/.env` | PostgreSQL Local, không có API key hoặc AUTH_SECRET sẵn cho integration |

Không thử key Production với URL Staging; không lấy secret từ log/dump hoặc ghi file
credential vào Git. Không chạy staging runner cũ (có các phase ghi), không kết nối ghi cloud.

### Những gì còn thiếu, lấy ở đâu và cách cung cấp

Đặt trong file env ngoài Git, ví dụ `C:\Novely_Backups\novely-staging-integration.env`,
chỉ gửi **đường dẫn**; không gửi giá trị qua chat/Terminal output. Có thể dùng file
Next/Express riêng, chưa ghi đè env Production hiện có.

| Biến/cấu hình | Cần từ đâu |
| --- | --- |
| NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY | Dashboard API Keys của **novely-staging**, cùng URL ref bcttdqldlvqtmepxhxwz |
| SUPABASE_SECRET_KEY / SUPABASE_STORAGE_SECRET_KEY | Modern server secret key của **Staging** từ API Keys; có thể cùng credential trong hai server env; adapter không nhận legacy JWT |
| DATABASE_URL của role Auth/User Staging giới hạn | Người quản trị DB của nhóm tạo/cấp quyền sau review SQL; không dùng postgres lâu dài. Chưa xác nhận role này tồn tại |
| SUPABASE_DB_ROLE | Tên role đã được nhóm duyệt/thực sự tạo; Pooler username `<role>.bcttdqldlvqtmepxhxwz` |
| AUTH_SECRET Staging | Tạo ngẫu nhiên server-only ≥32 ký tự, giống nhau ở Next/Express và **khác Production**; Codex có thể tự sinh khi chuẩn bị env riêng, không cần lấy từ Production |

URL/ref/host/port/CA đã biết, không cần xin lại. Biến cũ NOVELY_STAGING_SERVICE_KEY,
NOVELY_STAGING_PUBLIC_KEY, NOVELY_STAGING_DB_PASSWORD chưa còn trong tiến trình/file
được tìm; password migration cũ không tự biến thành credential role runtime mới.
Không yêu cầu PGPASSWORD Production hoặc JWT Production. Nếu chỉ có legacy key Staging,
cần cung cấp modern server key, hoặc duyệt hỗ trợ legacy adapter riêng trước dùng.

### Điều kiện môi trường chung trước browser test

- Next NEXT_PUBLIC_SUPABASE_URL **và** mọi server Supabase helper đều trỏ Staging;
  publishable/server keys phải cùng project. Các module ngoài Auth/User còn truy vấn
  Supabase trực tiếp: chỉ chuyển năm adapter mà giữ env Production vẫn không an toàn.
- Express DB và Storage cùng Staging ref; Prisma transition 21 bảng, TLS verify-full
  qua CA/hostname đã duyệt; API key không dùng thay credential PostgreSQL.
- DATABASE_PROFILE=supabase hiện vẫn admission Foundation read-only genres, **sẽ từ
  chối** role có quyền Auth/write. Cần duyệt triển khai access mode/admission dành riêng
  Staging Auth/User và grants/RLS đã audit live; chưa nới guard hoặc cấp quyền ở lượt này.
  Giữ search_path cố định pg_catalog,public và kiểm tra PUBLIC/membership/TEMP như
  database Local tạm, vì trigger invoker hiện có dùng tên bảng không schema-qualified.
- Không ghép Express PostgreSQL Local với Next Supabase Staging cho browser: IDs/dataset
  khác nhau. Không tạo Supabase project mới hoặc thêm stack Local mới để né blocker.
- AUTH_SECRET Staging dùng chung Next/Express, cookie HS256 novely_session, TTL 1/30
  ngày, HttpOnly/Lax/Path=/, Secure theo môi trường. Không xoay secret Production.
- Express CORS_ORIGINS cho đúng origin Next Local 3000/3100; server-only backend base
  URL cố định localhost:4000. Không wildcard hoặc nhận URL backend từ browser.
- Env Next hiện có trỏ Production: **không khởi chạy browser test ghi** trước gate này.

## 4. Năm adapter Next dự kiến — xin duyệt BE03.5b, chưa sửa

| File | Thay đổi tối thiểu và hành vi phải giữ |
| --- | --- |
| src/app/auth/actions.js | FormData → JSON boolean đúng hợp đồng; gọi Express login/register/logout; mirror duy nhất novely_session từ Set-Cookie về cookies() của Next, cả xóa cookie; unwrap error.message; giữ safeNext/redirect/revalidatePath |
| src/app/users/actions.js | Gọi PUT profile bằng multipart khi có File (không tự đặt boundary), POST follow bằng target ID; cookie actor + Origin đã kiểm tra; trả nguyên `{ok,message}`/`{ok,following}` hoặc error:string; giữ revalidate và không auto-retry toggle/commit unknown |
| src/server/auth/dal.js | getCurrentUser fetch /auth/me no-store với duy nhất cookie phiên; giữ getSession/requireUser/assertUser và DTO, không dùng JWT role làm quyết định cuối; chỉ cache theo request như React cache hiện có |
| src/server/services/profiles.js | Fetch ProfilePage no-store, không gửi viewerId; chỉ forward cookie khi server đã xác định viewer authenticated; metadata guest gọi không cookie dù browser đang login; chuyển 404 về null như page service cũ |
| src/server/services/users.js | Fetch PublicUserLegacy không cookie, unwrap một lớp data; giữ notFound và message; route API users hiện có không cần sửa khi service đủ |

Set-Cookie của server fetch không tự đến browser: adapter Auth phải phản chiếu đúng
Max-Age/Secure/SameSite/HttpOnly/Path, chỉ nhận response từ backend origin server-only.
Origin chuyển tiếp phải qua kiểm tra Next/allowlist, không tin Host/Origin tùy ý;
giữ CSRF kiểm tra của Server Actions. Response private và fetch có phiên dùng no-store,
không cache chéo viewer. Các quy tắc Next đã đọc từ docs cài trong node_modules.

Không cần sửa AuthForm/SessionProvider/Navbar/ProfileContent/ProfileActions/layout/proxy
hoặc UI Reader/Writer theo thiết kế này. Chưa thêm shared fetch helper vào src; nếu
cần một module server-only dùng chung để tránh lặp I/O, phải liệt kê thêm file trong
diff BE03.5b trước duyệt, không tự mở rộng frontend scope tại đây.

## 5. Đề xuất bcrypt 72 byte — chỉ đề xuất

Ưu tiên: đăng ký **mới** giữ min 6 ký tự nhưng thêm giới hạn ≤72 byte UTF-8 ở server,
ví dụ message `Mật khẩu tối đa 72 byte UTF-8.`; xác nhận password vẫn khớp chính xác.
ASCII 72 byte/36 ký tự á/18 emoji 4-byte ở ngưỡng; không dùng `.length` làm byte count.
Giữ max200 hiện có như guard ngoài và giữ nguyên bcrypt cost10/hash format.

Login cũ giữ 1–200 ký tự và bcrypt compare hiện tại, kể cả >72 byte; không trim,
normalize, pre-hash, re-hash hoặc đổi thuật toán âm thầm. Không thể suy ra password
cũ bị cắt chỉ từ hash; suffix sau 72 byte vẫn có thể khớp như trước. Reset/change-
password xử lý về sau theo scope riêng, không tự ép mất đăng nhập cũ.

Chưa đổi validation/hợp đồng Auth hoặc UI. Regression còn xác nhận đăng ký dài và
login legacy như BE03.2; cần duyệt đề xuất này rồi mới sửa register schema/message
và test boundary trong lượt tiếp theo. Không thêm dependency/schema để làm việc này.

## File thay đổi

- `backend/.env.example`, `backend/README.md`, `backend/package.json`.
- `backend/src/app.js`, `backend/src/config/env.js`.
- `backend/src/database/actor-context.js` (mới).
- `backend/src/modules/auth/auth.repository.js`, `auth.service.js`.
- `backend/src/modules/users/avatar.js`, `users-write.repository.js`, `users-write.service.js`.
- `backend/src/modules/users/supabase-avatar-storage.js` (mới).
- `backend/auth-tests/auth.test.js` (mock transaction hỗ trợ actor context).
- `backend/integration-prep-tests/storage.test.js` (mới).
- `backend/integration-prep-tests/limited-role.test.js` (mới).
- `backend/integration-prep-tests/helpers/limited-local.js` (mới).
- `docs/be03-5a-auth-user-integration-acceptance.md` (mới).

Không đổi dependency/lockfile, Next src/config, Prisma/schema nghiệp vụ nguồn,
Production role/database/Storage, Vercel hoặc main. Không commit/push.

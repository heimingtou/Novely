# Novely Backend — Foundation, Authentication và User/Profile Read

## BE04.2–BE04.6 — Novel/Chapter

17 API Novel/Catalog/Writer đã triển khai theo
[BE04.1](../docs/be04-1-novel-chapter-contract.md), nghiệm thu/giới hạn tại
[BE04.2–5 Local](../docs/be04-2-to-5-novel-chapter-acceptance.md) và
[BE04.6 Staging PG17](../docs/be04-6-novel-chapter-staging-acceptance.md). Role
novely_auth_staging đã mở đúng delta được duyệt, mode riêng supabase-novel-staging.
Auth verifier cũ vẫn từ chối union privileges; Production guard không thay đổi.
Next.js chưa chuyển Novel/Chapter sang Express; BE04.7 browser là gate riêng.

Chạy đúng bộ test Local từ root: `npm.cmd run test:novels --prefix backend`.
Helper tái sử dụng credential Local đã có, từ chối host cloud, chỉ clone DDL/FK/
trigger của `novely_restore_test` vào database ngẫu nhiên mới, không copy dữ liệu.
Test LOGIN riêng không superuser/BYPASSRLS, fixture synthetic, fake HTTP Storage;
database và role test bị xóa trong finally, không reset source/sequence.

Novel create/update dùng multipart (`title,description,status,genre` lặp, `cover`);
cover tạo mới bắt buộc, PNG/JPEG/WebP ≤750KiB, request ≤3MiB. Chapter save dùng JSON
`title,content,intent=draft|publish`, request ≤512KiB, content ≤50000 UTF-16 units.
Mọi write cần session DB và Origin allowlist. GET public published-only, Writer
own/admin; no-store. Ghi canonical `chapters.content`, trigger đồng bộ legacy.
Promotion reader→author qua function hẹp trong cùng transaction, không UPDATE(role)
bằng runtime. Mutation không tự retry khi commit/network không rõ kết quả.

Cover adapter server-only dùng ba biến `SUPABASE_COVER_STORAGE_PROJECT_REF`,
`SUPABASE_COVER_STORAGE_URL`, `SUPABASE_COVER_STORAGE_SECRET_KEY` riêng; thiếu cấu
hình trả503, Production bị chặn. Bucket covers đã provision đúng proposal Staging.
Old-cover deletion luôn tắt, không có env bật ngầm; ảnh mới chỉ cleanup khi DB work
thất bại trước COMMIT, unknown commit giữ ảnh để đối soát. Không dùng env Next hoặc
API server key làm tài khoản PostgreSQL.

Express 5 chạy độc lập với Frontend Next.js ở thư mục gốc, theo kiến trúc Layered Modular Monolith. Foundation cung cấp Prisma, readiness, transaction và cấu hình Supabase chỉ đọc. BE03 Auth/User đã tích hợp server-side Next trên Staging; BE04 Novel/Chapter đã nghiệm thu Local và Staging API, chưa Browser Integration.

Express Staging dùng env ngoài Git, không có password PostgreSQL quản trị:

```powershell
node --env-file=C:/Novely_Backups/novely-staging-runtime.env backend/src/server.js
```

Kiểm tra `http://localhost:4000/api/v1/health/ready`. Cold start có thể trả503 trong
khi TLS/admission đang chạy; chỉ ready khi guard hoàn tất, min1 giữ connection sau
idle. Không tự khởi động lại Next từ bước activation. Browser Writer cần fixture
genre ID dương: dữ liệu Staging hiện có chỉ một genre legacy ID âm; không nới
validation hoặc để lại fixture của lượt nghiệm thu để che giới hạn dữ liệu này.

## Yêu cầu và chạy local

- Node.js >= 24 và npm >= 10. Workspace hiện dùng Node.js 24.
- Chạy các lệnh sau từ thư mục gốc repository. Trên PowerShell, dùng `npm.cmd` nếu `npm.ps1` bị chặn.

```powershell
npm.cmd ci --prefix backend
if (-not (Test-Path -LiteralPath backend/.env)) {
  Copy-Item -LiteralPath backend/.env.example -Destination backend/.env
}
npm.cmd run dev --prefix backend
```

Chỉ sao chép `.env.example` khi chưa có `backend/.env`; giữ cấu hình riêng đã có. HTTP server và liveness `/api/v1/health` vẫn chạy với giá trị mặc định, không cần tạo `.env`, generate Client hoặc kết nối database. Readiness `/api/v1/health/ready` trả 503 nếu database/config/Client chưa sẵn sàng. Các lệnh Prisma và kiểm thử tích hợp cần DATABASE_URL hợp lệ như hướng dẫn bên dưới.

Chạy không có chế độ theo dõi file:

```powershell
npm.cmd start --prefix backend
```

Mở `http://localhost:4000/api/v1/health`, hoặc:

```powershell
Invoke-RestMethod http://localhost:4000/api/v1/health
```

Frontend tiếp tục chạy bằng lệnh hiện có ở root, ví dụ `npm.cmd run dev`, thường ở cổng 3000. Lệnh root không tự khởi động Express. Dừng Backend bằng Ctrl+C.

## Cấu hình môi trường

Node.js tự nạp **backend/.env** bằng `process.loadEnvFile()`. Đường dẫn được tính theo file module, nên chạy từ root hay `backend/` đều không nạp nhầm `.env` của Frontend. Biến đã đặt trong môi trường tiến trình được ưu tiên hơn file; có thể dùng Node `--env-file` để nạp cấu hình runtime ngoài Git mà vẫn giữ backend/.env Local. Không có `.env` thì dùng mặc định; cấu hình không hợp lệ khiến tiến trình thoát với mã 1.

| Biến | Mặc định | Ý nghĩa |
| --- | --- | --- |
| `NODE_ENV` | `development` | Nhận `development`, `test`, `production` |
| `PORT` | `4000` | Số nguyên từ 1 đến 65535 |
| `AUTH_SECRET` | Không có | Tối thiểu 32 ký tự, server-only; phải trùng Next.js khi dùng chung cookie. Thiếu/sai secret khiến thao tác Auth cần ký/xác minh token trả 500; không tạo tài khoản dở dang. Liveness không phụ thuộc secret |
| `CORS_ORIGINS` | localhost và 127.0.0.1, cổng 3000/3100 | Danh sách HTTP/HTTPS origin, phân cách bằng dấu phẩy |
| `DATABASE_PROFILE` | `local` | `local`: baseline19; `local-transition`: restore21; `supabase`: Production Foundation read-only; `supabase-auth-staging`: baseline11 policies; `supabase-novel-staging`: union41 policies/134 column privileges, chỉ ref Staging được duyệt |
| `DATABASE_URL` | Không có; ví dụ trong `.env.example` | Đích phải khớp profile, schema public; không cho SSL/options ghi đè trong URL |
| `SUPABASE_PROJECT_REF`, `SUPABASE_DB_HOST`, `SUPABASE_DB_ROLE` | Không có | Bắt buộc với Supabase; project/host đã duyệt và role runtime riêng, không dùng tài khoản quản trị |
| `DATABASE_CA_FILE` | Không có | Đường dẫn tuyệt đối tới CA tin cậy; Supabase bắt buộc xác minh certificate và hostname |

CORS trả origin cụ thể và hỗ trợ credentials cho origin được cấu hình; origin khác nhận JSON 403. Preflight được xử lý bởi middleware. Request không có `Origin` vẫn được phép ở endpoint đọc; mọi POST Auth bắt buộc có Origin chính xác trong allowlist, kể cả CLI/server. CORS không thay thế kiểm tra CSRF hoặc xác thực.

JSON request có giới hạn 100 KB; JSON sai nhận 400, payload quá lớn nhận 413, charset/encoding không hỗ trợ nhận 415. Lỗi nội bộ trả thông báo chung, không trả stack hoặc nội dung request. Express 5 chuyển lỗi/rejection của async handler về middleware xử lý lỗi; không cần thêm thư viện bọc async.

## API hiện có

### Authentication (BE03.2, Local)

| Endpoint | JSON input | Kết quả |
| --- | --- | --- |
| `POST /api/v1/auth/register` | `username, email, password, confirmPassword, agreeTerms:true` | 201 `{data:{user:SessionUser}}`, cookie 1 ngày |
| `POST /api/v1/auth/login` | `identifier, password, rememberMe:boolean=false` | 200 `{data:{user:SessionUser}}`, cookie 1 hoặc 30 ngày |
| `POST /api/v1/auth/logout` | Không yêu cầu body/session hợp lệ | 200 `{data:{ok:true}}`, xóa cookie |
| `GET /api/v1/auth/me` | Cookie tùy chọn | 200 `{data:SessionUser hoặc null}`; lỗi DB không bị biến thành null |

SessionUser chỉ gồm `id, username, role, avatar, expiresAt` (milliseconds). Không trả token,
email, password hash hoặc raw Prisma record. Role lấy từ DB, không từ body hoặc claim JWT.
Mọi response đi qua Auth router có `Cache-Control:no-store`. Cookie `novely_session`
dùng HS256, HttpOnly, SameSite=Lax, Path=/, không Domain, Secure khi NODE_ENV=production.
Logout xóa cookie ở cùng scope; JWT đã sao chép vẫn có hiệu lực đến hết hạn như Next hiện tại.
Không có refresh token/revocation store trong phạm vi này.

POST phải gửi `Origin` thuộc `CORS_ORIGINS`; JSON boolean thay cho checkbox `on`.
Thông báo validation/login/trùng tài khoản giữ như Next; HTTP lần lượt 400/401/409.
Origin sai/thiếu trả 403, lỗi kết nối DB trả 503. Input role/ID/hash không được dùng để ghi.

Chạy với cấu hình Local sẵn có trong `backend/.env`, bổ sung AUTH_SECRET ngoài Git.
Để dùng schema 21 bảng, chọn `DATABASE_PROFILE=local-transition` và URL Local
`127.0.0.1:5432/novely_restore_test`; không thay URL bằng production.
Client transition phải được generate theo hướng dẫn Foundation đã có.
Đặt cùng AUTH_SECRET với Next khi kiểm tra cookie giữa hai server; backend không tự nạp env Frontend.
Việc chuyển Server Actions/BFF và phản chiếu Set-Cookie về browser cần phê duyệt riêng.

Chỉ chạy bộ Auth, từ root:

```powershell
npm.cmd run test:auth --prefix backend
```

Bộ này yêu cầu `backend/.env` vẫn là profile `local` với credential Local đã duyệt;
tự pin đích `novely_restore_test`, dùng Prisma transition, và từ chối Supabase trước kết nối.
Fixture có prefix ngẫu nhiên, được dọn khi kết thúc; sequence Local có thể tăng do INSERT/rollback.
Không reset database hoặc chạy migration. Báo cáo: [BE03.2](../docs/be03-2-authentication-acceptance.md).

**Giới hạn bcrypt được giữ để tương thích:** validation vẫn 6–200 ký tự khi đăng ký,
1–200 khi login, nhưng bcrypt chỉ xử lý 72 byte UTF-8 đầu. Mật khẩu khác nhau sau
72 byte có thể cùng khớp. Chưa thay validation/hash; cần quyết định tương thích riêng trước khi đổi.
Production Foundation vẫn chỉ đọc genres, chưa được cấp quyền Auth hoặc bật write mode.
Không dùng bốn API này trên production trước review quyền/RLS và cutover riêng.

### User/Profile Read (BE03.3, Local)

- `GET /api/v1/users/:idOrUsername`: `{data:PublicUserLegacy}`, luôn công khai kể cả có cookie owner.
- `GET /api/v1/users/:idOrUsername/profile`: `{data:ProfilePage}`, chỉ owner nhận trường riêng và truyện nháp.

ID toàn số được ưu tiên hơn username; `me` là username bình thường, không phải alias session.
Không có user trả 404; ID số 0/vượt giới hạn integer trả 400. Cookie tùy chọn dùng Auth BE03.2
để verify JWT và đọc lại user DB; viewerId từ client không có tác dụng. Response no-store,
không chọn passwordHash. Birthday là YYYY-MM-DD, timestamp serialize ISO UTC.
Giữ giới hạn source: 20 reviews mới nhất rồi lọc published, 50 followingUsers mới nhất;
chưa phân trang danh sách truyện. Không có API ghi hoặc follow-toggle trong BE03.3.

Kiểm thử riêng: `npm.cmd run test:user-read --prefix backend`, dùng cùng guard/credential
Local như bộ Auth; fixture synthetic được dọn sau test. Không chạy bằng env Supabase.
[Báo cáo BE03.3](../docs/be03-3-user-profile-read-acceptance.md) ghi đầy đủ kết quả và giới hạn.

### Profile Update, Avatar & Follow (BE03.4, Local)

- `PUT /api/v1/users/me/profile`: JSON hoặc multipart, username/email và các field
  bio/birthday/gender/phone/facebook; multipart có thể kèm avatar File. Trả
  `{data:{ok:true,message:"Cập nhật hồ sơ thành công!"}}`.
- `POST /api/v1/users/:id/follow-toggle`: target ID nguyên dương khác actor; trả
  `{data:{ok:true,following:boolean}}`.

Cả hai yêu cầu cookie session còn user DB, Origin chính xác trong allowlist và
trả no-store. Không nhận actor ID, role, hash, counters hoặc avatar URL từ client.
Profile là PUT: field tùy chọn bỏ trống được lưu null, không phải PATCH từng field.

Profile body tối đa 3 MiB kể cả multipart overhead/chunked, avatar tối đa 2 MiB,
PNG/JPEG/WebP theo magic bytes. Dùng Node native Request.formData sau khi giới hạn
buffer; các endpoint khác giữ JSON limit 100 KB. User/profile cập nhật atomic;
profile khóa row của actor; follow dùng advisory locks theo thứ tự ID và row lock actor,
không mở UPDATE policy cho user khác để khóa target. Trigger hiện có tự cập nhật counters.
Actor context đặt transaction-local từ user DB đã xác minh, được reset khi commit/rollback.

`createApp({avatarStorage})` nhận adapter `upload({bucket,key,bytes,contentType})`
trả canonical public URL và `removeOwned(url,actorId)` kiểm tra đúng project/bucket/
actor UUID trước khi xóa. Upload phải upsert:false, không tái sử dụng key.
Adapter Supabase native fetch đã được nối qua config server-only vào `createApp()`/
startup. Thiếu bất kỳ setting Storage nào thì upload trả 503 STORAGE_UNAVAILABLE;
JSON/multipart không có avatar vẫn hoạt động. Cấu hình trong `.env.example` yêu cầu
canonical Staging origin/ref và modern sb_secret key; từ chối project Production đã biết.
Chỉ gửi key ở apikey, không Bearer; không redirect, không retry, timeout 10 giây,
không trả provider error payload. Không tự nạp env/credential Frontend hoặc Production.

`SUPABASE_STORAGE_DELETE_OLD` mặc định không bật: giữ ảnh cũ khi luồng Next chưa cutover.
Chỉ đặt `exclusive-writers` sau review phối hợp tất cả writer. Rollback chắc chắn vẫn
dọn ảnh mới. Kiểm thử adapter dùng HTTP intercept, chưa gọi Storage cloud thật.

Chỉ dọn ảnh mới khi công việc transaction thất bại trước bước commit; chỉ dọn ảnh
cũ sau commit thành công. COMMIT_OUTCOME_UNKNOWN trả 503: giữ ảnh và đọc lại hồ sơ/
isFollowing trước khi người dùng quyết định thao tác tiếp; không tự retry toggle.
Cleanup lỗi không đảo ngược commit, có log an toàn để đối soát ảnh dư.

Kiểm thử: `npm.cmd run test:user-write --prefix backend`. Bộ read và write chọn
file riêng, không tự chạy lẫn nhau. Xem [báo cáo BE03.4](../docs/be03-4-user-profile-write-acceptance.md)
về concurrency, quyền DB/RLS và các gate trước tích hợp.

### Chuẩn bị tích hợp (BE03.5a)

`npm.cmd run test:integration-prep --prefix backend` kiểm tra native Storage bằng HTTP
intercept và role LOGIN giới hạn trong database Local tạm `novely_be035a_<random>`.
Chỉ admin setup/cleanup có quyền quản trị; DML/HTTP/row lock/RLS chạy với role thật
NOSUPERUSER/NOBYPASSRLS, không ownership/membership. Metadata users/profiles/follows
và trigger invoker được copy từ Local restore, không copy dữ liệu hay sửa schema nguồn.
Role/database tạm được xóa sau test. Script yêu cầu credential Local có CREATEROLE/
CREATEDB để setup, không yêu cầu hoặc nhận credential Production.

RLS test chặn sửa user/profile/follow người khác, role/hash/counters trái phép và DDL;
đăng ký dùng INSERT ba cột qua Prisma raw parameterized để không xin INSERT role/counters.
Đây là bằng chứng Local cho ba bảng Auth/write, chưa là migration/RLS Staging hoặc
kiểm chứng toàn bộ SELECT novels/reviews dưới role hạn chế.

Env Next đã cung cấp hiện trỏ Production; chưa được dùng cho browser test. Báo cáo
[BE03.5a](../docs/be03-5a-auth-user-integration-acceptance.md) ghi credential Staging
còn thiếu, năm adapter Next cần duyệt và đề xuất bcrypt, chưa đổi validation.

### Health

BE03.5b Staging đã kích hoạt runtime `novely_auth_staging`, admission riêng và bucket
avatars; Production Foundation vẫn chỉ đọc. Env ngoài Git:
`C:\Novely_Backups\novely-staging-runtime.env` (Express),
`C:\Novely_Backups\novely-next-staging.env` (Next, không credential quản trị).
Xem [nghiệm thu kích hoạt](../docs/be03-5b-staging-activation-acceptance.md).
Chưa sửa adapter Next hoặc chạy browser; receipt chuẩn bị cũ bên dưới là lịch sử.

Chuẩn bị Staging BE03.5b: API keys và PostgreSQL17 đã audit chỉ đọc; bucket avatars
chưa tồn tại, runtime role/grants/admission mới còn chờ duyệt. Xem
[phương án Staging](../docs/be03-5b-staging-preparation.md). Chưa bật mode Auth/User
Staging hoặc sửa Next. `npm.cmd run test:staging-prep --prefix backend` chỉ kiểm chứng
proposal trên Local cô lập, không thực thi grants/bucket cloud.

`GET /api/v1/health` trả HTTP 200, `Cache-Control: no-store` và:

```json
{
  "data": {
    "status": "ok",
    "service": "novely-backend",
    "timestamp": "2026-11-25T00:00:00.000Z",
    "uptime": 12
  }
}
```

`timestamp` là thời điểm UTC hiện tại; `uptime` là số giây tiến trình đã chạy. Endpoint này chỉ kiểm tra tiến trình Express, không xác nhận kết nối database.

`GET /api/v1/health/ready` kiểm tra kết nối bằng truy vấn đọc qua
Route → Controller → Service → Repository → Prisma → PostgreSQL. Trả 200 khi sẵn sàng:

```json
{ "data": { "status": "ready", "service": "novely-backend" } }
```

Nếu kết nối lỗi, chưa generate Client hoặc hết thời gian, trả HTTP 503 với
`error.code=DATABASE_UNAVAILABLE`. Cả hai trường hợp dùng `Cache-Control: no-store`.
Endpoint không trả URL/host/user hay SQL, không đọc dữ liệu nghiệp vụ và không ghi dữ liệu.
Thời hạn phản hồi là 2 giây; probe dùng transaction READ ONLY với SQL timeout
1 giây, chờ transaction tối đa 1 giây và transaction timeout 1,5 giây. Các request
đồng thời chia sẻ một probe còn chạy, không tiếp tục tạo query khi probe cũ chưa kết thúc.

Đường dẫn/phương thức chưa được triển khai trả JSON 404. Định dạng lỗi giữ theo Backend Next.js hiện có:

```json
{ "error": { "code": "NOT_FOUND", "message": "Không tìm thấy đường dẫn API." } }
```

## Cấu trúc và trách nhiệm

```text
backend/
├── .env.example
├── .gitignore
├── README.md
├── package.json
├── package-lock.json
├── prisma.config.mjs          # Cấu hình Prisma 7, nạp riêng backend/.env
├── prisma/
│   ├── schema.prisma          # 19 model introspected, @map/@@map
│   └── README.md              # Giới hạn PostgreSQL và báo cáo BE02.2
├── scripts/
│   ├── prisma.js              # CLI validate/generate/format/introspect, che secret
│   ├── snapshot-database.js   # Chụp metadata đọc, không chụp dữ liệu người dùng
│   ├── lib/catalog.js
│   └── sql/catalog-snapshot.sql
├── src/
│   ├── app.js                 # Cấu hình Express, không mở cổng
│   ├── server.js              # Nạp môi trường, mở cổng, tắt server
│   ├── routes.js              # Router /api/v1
│   ├── config/env.js
│   ├── config/database.js     # Kiểm tra URL Local, cấu hình pool
│   ├── database/prisma.js     # getPrisma()/disconnectDatabase(), khởi tạo trễ
│   ├── database/transaction.js # Service chọn transaction, truyền client cho repository
│   ├── generated/prisma/      # Client tự generate, gitignore
│   ├── middlewares/
│   │   ├── cors.js
│   │   ├── error-handler.js
│   │   └── not-found.js
│   ├── shared/errors/api-error.js
│   ├── shared/errors/database-error.js # Prisma/SQLSTATE → HTTP, thông báo an toàn
│   ├── shared/http/json.js    # BigInt/Date/null, bỏ passwordHash/password_hash
│   └── modules/
│       ├── health/            # routes → controller → service → repository
│       ├── users/
│       ├── novels/
│       ├── chapters/
│       ├── library/bookshelf.repository.js # Repository tham chiếu, chưa có API
│       ├── reading/
│       └── forum/
├── integration/
│   ├── prisma.test.js          # 77 test BE02.2, truy vấn đọc
│   ├── express-database.test.js # 49 test BE02.3, CRUD/transaction/trigger
│   └── helpers/              # Fixture và HTTP harness chỉ dành cho test
└── tests/                    # Không cần database
    ├── app.test.js
    ├── env.test.js
    ├── database.test.js
    ├── database-errors.test.js
    ├── readiness.test.js
    ├── repository-transaction.test.js
    ├── serialization.test.js
    ├── server.test.js
    └── helpers/http.js
```

Health có repository riêng cho readiness; Library chỉ có repository tham chiếu,
chưa có route/service nghiệp vụ. Các module còn lại vẫn là thư mục dành chỗ.
Luồng thống nhất: `routes → controller → service → repository → Prisma → PostgreSQL`.
Liveness không gọi repository. Các module cùng chạy trong một ứng dụng Express.

Giữ Supabase làm nền tảng PostgreSQL và lưu ảnh của dự án; BE02.2 chỉ kết nối database Local đã nghiệm thu. Logic `jose`, `bcryptjs`, Zod, dịch vụ và Storage trong `src/` của Next.js được giữ nguyên để tái sử dụng ở task tương ứng. Khi chuyển module, cần thay các phụ thuộc Next.js như `next/headers`, `next/cache`, `server-only` và alias `@/` bằng adapter phù hợp; không import trực tiếp chúng vào Express.

## Prisma ORM Foundation

Prisma CLI, Client và `@prisma/adapter-pg` cố định **7.10.1**, driver `pg` **8.23.1**. Backend giữ JavaScript ES Modules. Generator `prisma-client-js` hiện còn được hỗ trợ trong Prisma 7, xuất JavaScript dùng được trực tiếp từ ESM, có trạng thái deprecated cần xem lại khi nâng major sau này.

Nhập DATABASE_URL thật vào `backend/.env` bằng trình soạn thảo, dùng ví dụ đã che mật khẩu trong `.env.example`. Không ghi URL thật vào Terminal command, README hoặc Git. Không dùng Supabase URL trong BE02.2. Các lệnh dưới đây chạy từ root:

```powershell
npm.cmd run db:validate --prefix backend
npm.cmd run db:generate --prefix backend
npm.cmd run db:snapshot --prefix backend
npm.cmd run test:db --prefix backend
```

`db:snapshot` chỉ đọc định nghĩa bảng/cột/ràng buộc/index/trigger/function, quyền,
policy, sequence và số dòng; lưu baseline được gitignore tại `backend/.local/`.
Tạo baseline trước lần introspect đầu tiên; giữ nguyên baseline trong cả lượt đối
chiếu. Chỉ chụp lại khi chủ động bắt đầu lượt đối chiếu mới trên database đã xác nhận.

Schema đã được introspect và đặt tên model/cột rõ ràng. Khi cần đối chiếu lại với
Local, dùng `npm.cmd run db:introspect --prefix backend`; lệnh chỉ đọc database,
có ghi lại file schema.prisma, cần xem Git diff sau đó. Các lệnh Prisma không
cung cấp db push, migrate/reset hoặc seed. Migration SQL chuyển tiếp BE02.4
được tách riêng và chỉ cho phép chạy trên `novely_restore_test` qua tool Local.

Repository tương lai lấy Client bằng `const prisma = await getPrisma()` từ
`src/database/prisma.js`. Các lời gọi đồng thời trong một tiến trình chia sẻ một
Client và một pool, tối đa 5 connection. Không khởi tạo Client hoặc disconnect sau
mỗi request. Khi tắt server, HTTP đóng trước, sau đó `$disconnect()` và `pool.end()`;
script độc lập phải gọi `disconnectDatabase()` trong finally.

Pool có connection timeout 5 giây, idle timeout 10 giây và statement timeout
15 giây. Các session của pool dùng UTC để xử lý đúng timestamptz với adapter
Prisma 7; không thay cấu hình PostgreSQL toàn cục. Xem [báo cáo và các giới hạn ánh xạ](prisma/README.md)
trước khi viết bất kỳ migration hoặc API nghiệp vụ nào.

## Repository và transaction

`createBookshelfRepository({ getClient })` hỗ trợ dependency injection và các
thao tác find/create/updateStatus/remove theo khóa `(userId, novelId)`. Mỗi hàm
nhận tùy chọn `{ transaction }`; nếu có, chỉ dùng client đó, không lấy root client.
Repository chỉ chọn cột công khai, không tăng counter trong code.

Service chủ động mở transaction khi nhiều thao tác cần thành công hoặc thất bại
cùng nhau. Ví dụ quy ước cho module sau này, chưa được mount thành API:

```javascript
const repository = createBookshelfRepository();
await withTransaction(async (transaction) => {
  await repository.create({ userId, novelId }, { transaction });
  await repository.updateStatus(userId, novelId, "reading", { transaction });
});
```

`withTransaction` nằm ở `src/database/transaction.js`, mặc định maxWait=2 giây,
timeout=5 giây, cho phép truyền options hoặc transaction đang có. Callback lỗi
được ném nguyên vẹn để Prisma rollback và middleware phân loại. Không tự mở
transaction cho mọi request, không tự retry callback có thể có tác dụng bên ngoài.

JSON trả BigInt thành chuỗi thập phân, Date thành ISO 8601, giữ null, loại cả
`passwordHash` và `password_hash` ở mọi cấp. Không sửa BigInt.prototype. Các module
vẫn phải select/projection an toàn; replacer là lớp bảo vệ cuối.

Xem [báo cáo BE02.3](docs/be02_3-express-database-integration.md) để biết bảng lỗi HTTP,
phương án fixture/commit/cleanup và kết quả kiểm thử đầy đủ.

## Kiểm thử

```powershell
npm.cmd test --prefix backend
```

Dùng `node:test`, `assert` và HTTP server thật ở cổng ngẫu nhiên; `npm test` không cần Supabase, credential, test database hay cổng 4000 còn trống. Hiện có **94 tests**: 60 test trước đây và 34 test mới BE02.3. Integration test được tách riêng trong `integration/`, chỉ chạy qua các lệnh DB bên dưới.

```powershell
npm.cmd run test:db:prisma --prefix backend # 77 test đọc BE02.2
npm.cmd run test:db:http --prefix backend   # 49 test Express/CRUD BE02.3
npm.cmd run test:db --prefix backend        # 126 test, chạy hai file tuần tự
```

Test ghi yêu cầu cả 19 bảng Local rỗng và catalog khớp baseline BE02.2. Phần lớn
fixture nằm trong transaction/savepoint rồi rollback. Ca commit thật dùng ID
âm riêng và marker tổng hợp; kiểm tra từ connection khác rồi cleanup trong finally.
Bảng IDENTITY được nạp bằng Prisma raw SQL với `OVERRIDING SYSTEM VALUE`, các
bảng composite dùng Prisma Model.create; không gọi nextval hoặc reset sequence.
HTTP CRUD thử nghiệm chỉ tồn tại trong test harness, server chính thức trả 404.

Kết quả BE02.3: 94 unit + 126 integration + 479 SQL đều PASS; sau test còn đúng
19 bảng rỗng, 57 index, 11 trigger, 4 function, cả 10 sequence chưa sử dụng.

Để chạy bộ model test Frontend hiện có, dùng `npm.cmd test` từ root.

## Migration chuyển tiếp BE02.4

Database phục hồi `novely_restore_test` đã được nâng từ 16 lên **21 bảng** trên
Local, giữ hai bảng legacy và dữ liệu để Next.js tiếp tục hoạt động. Database
`novely_reconcile_test` vẫn là baseline 19 bảng của BE02.2/3, không được chỉnh
sửa trong BE02.4. Runtime Express và Client chính tiếp tục giữ cấu hình cũ.

Library cũ giữ `reading_status = NULL` theo xác nhận người dùng. Client chính
khai báo trạng thái bắt buộc, vì vậy BE02.4 tạo Prisma schema/Client chuyển tiếp
riêng, chưa chuyển cấu hình runtime Express sang database có dữ liệu này.

Chạy từ root:

```powershell
npm.cmd run db:transition:validate --prefix backend
npm.cmd run db:transition:generate --prefix backend
npm.cmd run test:transition --prefix backend
```

Tool dùng credential Local trong `backend/.env` ở bộ nhớ, chỉ kết nối
`127.0.0.1:5432/novely_restore_test` và xác minh lại database qua SQL. Không cần
đổi DATABASE_URL của ứng dụng hoặc nạp `.env` Frontend. Client riêng được sinh
trong `src/generated/prisma-transition/`; báo cáo tổng hợp/test log ở `.local/`,
đều được gitignore.

`db:transition:check` và `db:transition:apply` chỉ dùng cho bản restore nguyên
trạng 16 bảng; database hiện tại đã apply sẽ bị chặn chạy lại. Bộ 43 test chuyển
tiếp tách khỏi 94 unit test và 126 integration test baseline. Nó thử auto ID thật
nên sequence tăng dù fixture được rollback/dọn sạch; không reset sequence.

Xem [báo cáo BE02.4](../docs/database-migration-preparation.md) và
[hướng dẫn migration, rollback và triển khai có phê duyệt](../database/migrations/README.md).
Final review giữ Next.js Writer là luồng chính, thêm retry giới hạn cho từng câu
ghi 40P01 và thử helper với deadlock thật. Xem
[kết quả review](../docs/backend-predeployment-review.md) và
[runbook triển khai](../docs/supabase-deployment-runbook.md). Test Local không thay
kiểm thử PostgreSQL 17, quyền Supabase hoặc PostgREST.

Ngày 27/11/2026, migration Production BE02.4 đã COMMIT sau phê duyệt; hậu kiểm
SQL và PostgREST PASS, schema chuyển tiếp 21 bảng. Xem
[biên bản nghiệm thu Production](../docs/be02-4-production-acceptance.md).
Chưa đủ bằng chứng về deployment Vercel Production chứa bản sửa retry Writer
để Resume. Tại mốc BE02.4, runtime Express vẫn giữ gate Local; phần tích hợp
Supabase của BE02.5 được ghi nhận riêng bên dưới. Chưa chuyển API nghiệp vụ.

## Tài liệu tham khảo

BE02.5 đã nghiệm thu: profile Supabase kiểm tra TLS, identity, quyền và đủ 21
bảng trước khi giao từng kết nối mới cho Prisma; dùng Client chuyển tiếp hiện
có. Role novely_backend chỉ có SELECT genres trong phạm vi dữ liệu ứng dụng,
không BYPASSRLS hoặc quyền quản trị. Policy SELECT riêng cho role này giữ RLS
bật và cho Prisma thấy đúng 24 thể loại. HTTP health/ready production trả 200
qua tiến trình Express kiểm tra, không phải deployment Vercel. Hai profile Local
vẫn PASS. Credential runtime nằm ngoài Git tại
`C:\Novely_Backups\novely-backend-runtime.env`, không thay backend/.env Local.
Xem [cấu hình và nghiệm thu BE02.5](../docs/be02-5-supabase-integration.md).

- [Express 5 — Error handling](https://expressjs.com/en/5x/guide/error-handling/)
- [Express — CORS middleware](https://expressjs.com/en/resources/middleware/cors/)
- [Node.js — process.loadEnvFile](https://nodejs.org/docs/latest-v24.x/api/process.html#processloadenvfilepath)


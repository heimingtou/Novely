# BE03.5b — Browser Integration Auth/User

Ngày 29/11/2026, feature/auth-user, bắt đầu từ activation `8f29a1a`.
**PASS phần tích hợp có phạm vi; hai server Staging Local đang chạy để bàn giao.**
Không thay Production, Vercel, schema/quyền DB, UI hoặc dependency; không commit/push.

## Thay đổi

Năm adapter server đã nối đủ tám API Express theo BE03.1:

- auth/actions: login/register/logout, checkbox → boolean, mirror novely_session,
  giữ safeNext, redirect và revalidate layout; redirect ngoài catch để không nuốt lỗi Next.
- users/actions: profile multipart whitelist + File, follow-toggle; giữ DTO action,
  thông báo lỗi, assert session và revalidation. Không trực tiếp ghi Supabase/Storage.
- auth/dal: getCurrentUser đọc /auth/me sau verify token, DB role quyết định cuối;
  giữ getSession/requireUser/assertUser và request-scoped React cache.
- services/profiles: ProfilePage, guest metadata không forward cookie/viewerId,
  owner do backend xác định; 404 → null như source cũ.
- services/users: PublicUserLegacy luôn không cookie, giữ envelope qua route cũ.

Đã thông báo lý do/phạm vi trước khi thêm helper server-only
`src/server/backend-auth-user.js`: tập trung transport để không lặp bảo vệ cookie/
Origin/error ở năm file. Base URL cố định Local allowlist, project Next bắt buộc
Staging, chỉ forward cookie phiên, mutation yêu cầu Origin allowlist, fetch no-store,
redirect:error, không retry. Chỉ mirror một cookie novely_session có HttpOnly/Lax/
Path=/, không Domain; giữ Max-Age/Expires/Secure, kể cả xóa cookie. Cookie/JWT/hash
không trả JSON hoặc log. Network mutation không rõ kết quả yêu cầu đọc lại trạng thái;
COMMIT_OUTCOME_UNKNOWN giữ nguyên message/code, không tự toggle lại.

Đăng ký mới thêm ≤72 byte UTF-8 ở Next server và backend Zod, message
`Mật khẩu tối đa 72 byte UTF-8.`. Giữ min6/max200 ký tự như guard ngoài, cost10 và
hash format; login cũ vẫn 1–200, không trim/pre-hash/đổi thuật toán. Test legacy
chứng minh hash mật khẩu dài cũ vẫn login được dù đăng ký mới bị chặn.

## Env và vận hành

Đã so sánh trong bộ nhớ, không in giá trị: Next/Express/Storage cùng ref
bcttdqldlvqtmepxhxwz, AUTH_SECRET và server key khớp, mode DB supabase-auth-staging;
env Next không có DATABASE_URL/password audit. Runtime admission PG17 xác minh
TLS/role/RLS/quyền như activation. Không nạp Downloads\.env Production.

- Express: C:\Novely_Backups\novely-staging-runtime.env.
- Next: C:\Novely_Backups\novely-next-staging.env.

Hai lỗi vận hành đã xử lý trong phạm vi Staging:

1. Next worker trên Node24 không chấp nhận --env-file khi truyền qua NODE_OPTIONS.
   Launcher `backend/scripts/next-staging.cjs` nạp env trong bộ nhớ, kiểm target rồi
   chạy Next CLI; không thay dependency hoặc next.config. Dùng launcher cho dev/build.
2. Pool idle 10 giây làm mất hết kết nối, admission remote dài hơn deadline readiness.
   Chỉ profile supabase-auth-staging giữ min1 connection; Production không thêm min,
   không đổi timeout readiness/SQL hoặc nới guard. Unit test xác nhận scope; ready
   sau idle đã 200. Tiến trình Express bàn giao có bước prewarm admission trước listen.

## Kết quả kiểm thử

| Kiểm tra | Kết quả |
| --- | --- |
| Build Next 16.4.6 webpack bằng env Staging | PASS compile/TypeScript/static generation/traces, exit0 |
| BFF + byte-boundary unit, actual source với mock I/O Next | PASS 2/2 |
| Backend Auth regression (DB Local fixture synthetic) | PASS 20/20, gồm login hash cũ >72 byte |
| Staging admission scope/min pool/TLS unit | PASS 2/2 |
| ESLint riêng adapter/helper/test source | PASS |
| Chrome headless browser → Next actions → Express → PG17/Storage Staging | PASS 7/7 nhóm |
| GET homepage, /auth, Express health và ready lúc bàn giao | HTTP200 tất cả |

Byte cases: ASCII72/73, á36/37 (72/74 byte), emoji18/19 (72/76 byte), Next và Express
validation thống nhất; login các chuỗi đó vẫn parse theo quy tắc cũ.

Browser đã kiểm:

1. Register 73-byte bị từ chối với message đúng.
2. Register 72-byte thành công, /users/me redirect tới ID, cookie HttpOnly/Lax TTL1 ngày.
3. Sửa bio/avatar bằng multipart, thành công và tồn tại sau reload.
4. Follow/unfollow qua action, trạng thái giữ sau reload.
5. Context browser guest không nhận email/nút sửa; GET API public cũ qua BFF đúng DTO.
6. Logout xóa cookie thực sự khỏi browser.
7. Login sai có message cũ, login đúng rememberMe có TTL30 ngày.

Browser fixture là user/email example.invalid ngẫu nhiên; tài khoản phụ đăng ký qua
Express để kiểm follow. Admin chỉ dọn đúng IDs fixture và avatar actor/UUID do lượt
test tạo. Counts users/profiles/follows khớp snapshot trước test sau cleanup; không
reset database/identity, không thay grants. Browser/context đã đóng, không lưu cookie
state hoặc trace có credential. Screenshot synthetic và receipt giữ ignored tại
backend/.local/browser-integration/. Source smoke opt-in:
`tests/browser-auth-user-staging.mjs`, yêu cầu NOVELY_BROWSER_STAGING_APPROVED đúng
ref, không được chạy mặc định trong test/e2e hoặc vào server không rõ env.

Có warning aspect-ratio logo từ UI hiện có; không sửa CSS/component. Một lần dev
stream bị đóng khi điều hướng test; smoke và các request bàn giao sau đó PASS. Các
selector smoke ban đầu đã sửa theo label submit thực tế, không đổi UI để ép test.

## Bàn giao và kiểm thử thủ công

- Website: **http://localhost:3000**; Auth: **http://localhost:3000/auth**.
- Express: **http://localhost:4000/api/v1/health/ready**.
- Phiên bàn giao: Express PID3780, Next listener PID19892 (parent CLI PID10148).
  PID chỉ đúng tại lúc ghi báo cáo; kiểm lại command line trước khi dừng, không kill mọi node.

Đăng ký tài khoản test mới (6 ký tự trở lên, ≤72 byte UTF-8), mở /users/me, sửa bio/
avatar PNG/JPEG/WebP ≤2MiB và reload. Dùng context/browser khác đăng ký tài khoản thứ
hai để kiểm Follow/Following/unfollow; kiểm guest không thấy trường riêng. Thử logout,
login sai, login nhớ30 ngày. Dữ liệu manual mới nằm Staging và không tự bị cleanup
như fixture automation; không dùng thông tin cá nhân/password Production.

### Khởi động lại

Từ C:\Novely\Novely, dừng đúng server cũ trước khi chạy hai lệnh trong **hai terminal**:

```powershell
node --env-file=C:/Novely_Backups/novely-staging-runtime.env backend/src/server.js
```

```powershell
node backend/scripts/next-staging.cjs dev --hostname localhost --port 3000
```

Nếu ready trả503 ngay lúc cold start, chờ admission hoàn tất vài giây rồi kiểm tra
lại GET ready; min1 giữ kết nối sau đó. Không cần đổi backend/.env Local hoặc env
Production. Next launcher kiểm ref và backend URL trước khi chạy. Build lại khi cần:
`node backend/scripts/next-staging.cjs build --webpack` (dừng dev trước để không tranh .next).

## File mới/sửa và giới hạn

- Năm src adapter đã duyệt và src/server/backend-auth-user.js mới.
- backend/src/modules/auth/validation.js; backend/auth-tests/auth.test.js.
- backend/src/config/database.js (chỉ min1 Staging);
  backend/staging-prep-tests/admission-mode.test.js.
- backend/scripts/next-staging.cjs.
- tests/auth-user-integration.test.mjs; tests/browser-auth-user-staging.mjs.
- docs/be03-5b-browser-auth-user-acceptance.md.
- AGENTS.md: Next dev tự đổi cấp heading trong block agent rules; không sửa quy tắc
  hoặc cấu hình Next để chống cơ chế tự sinh này. Cache Microsoft có sẵn giữ nguyên.

Không sửa component/layout/CSS/routing/proxy/dependency, schema hay quyền cloud;
không mở BE04. Old-avatar cleanup vẫn off theo môi trường đã duyệt; fixture cleanup
chỉ xóa object do automation tạo. Chưa triển khai Production/Vercel hoặc commit/push.

# BE03.3 — User & Profile Read: nghiệm thu Local

Ngày 29/11/2026. Branch `feature/auth-user`, bắt đầu từ commit BE03.2
`4d99cd9`. Trước triển khai: tracked working tree sạch, không có BE03.3 dở dang;
chỉ cache `Microsoft/` untracked có sẵn. Không chuyển branch, pull/merge/rebase,
commit/push hoặc tạo PR.

## Kết quả triển khai

- `GET /api/v1/users/:idOrUsername` → 200 `{data:PublicUserLegacy}`.
- `GET /api/v1/users/:idOrUsername/profile` → 200 `{data:ProfilePage}`.

Đối chiếu [hợp đồng](be03-1-auth-user-contract.md),
[public service Next](../src/server/services/users.js) và
[profile service Next](../src/server/services/profiles.js). Không sửa các file này.
Router → service → repository → Prisma transition hiện có, không thêm dependency.

PublicUserLegacy giữ snake_case, level, created_at, profile `{avatar,bio,fb_link}`
hoặc null và chỉ novels published. Giữ nguyên các trường truyện trong source,
status gốc, thứ tự last_chapter_at DESC NULLS LAST. Cookie owner không mở rộng DTO này.

ProfilePage giữ đủ id/name/username/role/bio/avatar/facebook/createdAt,
followers/following/isFollowing, stories/posts/reviews/followingUsers. Cụ thể:

- Stories theo updated_at DESC; khách/người khác chỉ published, owner thấy cả draft.
  URL `/novels/:slug` hoặc `/Writer/novels/:id`; trạng thái Đang cập nhật/Hoàn thành/
  Chưa xuất bản, description/cover/null/chapter count theo source.
- Reviews lấy 20 mới nhất **trước** khi lọc published, kể cả owner; null content → `""`.
  Không chuyển published filter vào SQL trước LIMIT vì sẽ đổi kết quả source.
- followingUsers lấy 50 mới nhất theo follows.created_at, giữ id/name/username;
  isFollowing dựa viewer DB đã xác minh, false khi khách/chính chủ. Counters đọc từ users.
- Chỉ owner có email/phone/birthday/gender/genderLabel. Truy vấn đầu chỉ chọn các
  trường công khai; SELECT riêng tư chạy sau kiểm tra owner. Profile thiếu hoặc
  nullable giữ chuỗi rỗng ở ProfilePage; public profile thiếu giữ null. Birthday
  serialize YYYY-MM-DD; timestamp serialize ISO UTC qua JSON của backend.

Cookie parser được tách nguyên logic BE03.2 thành `auth/session.js`, dùng chung với Auth.
Profile route tái sử dụng `createAuthService().me()` và Auth repository để verify JWT,
đọc lại user DB. Không nhận viewerId từ query/body/header; role admin không thay quyền
sở hữu. User session bị xóa được coi là khách. Token sai/hết hạn/cookie malformed hoặc
trùng được coi là khách; lỗi DB khi đọc session vẫn trả lỗi, không hạ thành guest.

Không SELECT hoặc trả passwordHash trong luồng đọc, kể cả truy vấn session.
Tất cả response đi qua User router có Cache-Control:no-store; không dùng React cache,
cache global hay giữ viewer trên đối tượng service. Lỗi đi qua error handler hiện có,
không trả diagnostic/SQL/token. User không tồn tại trả 404 NOT_FOUND với message
`Không tìm thấy người dùng`; numeric ID 0/vượt int PostgreSQL trả 400 VALIDATION_ERROR.

## Kiểm thử

Lệnh đã chạy từ backend: `npm.cmd run test:user-read`.
**PASS 13/13, FAIL 0, skipped 0** (một bài tổng và 12 trường hợp con).
Không chạy lại Foundation, BE03.2 hoặc bộ kiểm thử không liên quan.

| Trường hợp | Kết quả |
| --- | --- |
| PublicUserLegacy deep equality, ID/username/URL-encoded/leading-zero ID, published ordering/nulls | PASS |
| ProfilePage guest deep equality, mapping status/URL, posts=[], reviews/following limits | PASS |
| Owner có PII, birthday date-only và draft; review unpublished vẫn ẩn | PASS |
| Admin/người theo dõi không có PII/draft; viewerId/header giả bị bỏ qua | PASS |
| Owner/non-follower/follower/guest song song, không cache lẫn private DTO | PASS |
| Thiếu profile và profile toàn null, các default DTO đúng | PASS |
| Token invalid/expired/wrong secret, cookie malformed/duplicate → guest, không query session DB | PASS |
| Public endpoint bỏ qua cookie hoàn toàn, không SELECT PII dù caller là owner | PASS |
| Username toàn số ưu tiên ID, không tồn tại 404, numeric ID ngoài miền 400, username case-sensitive/me literal | PASS |
| Gender labels, thay đổi DB/follow/counters hiện ngay | PASS |
| DB outage ở user/session/novel/review/follow/count/private query → 503 an toàn | PASS |
| Viewer DB đã xóa không dùng JWT cũ để nhận quyền | PASS |

Kiểm thử HTTP thật với Express và Prisma/PostgreSQL Local, fixture synthetic:
owner/viewer admin/user thiếu profile/user có username toàn số, 52 followed users,
truyện public/draft và 22 reviews. Các truy vấn runtime được kiểm tra projection để
phát hiện chọn passwordHash và chọn PII sai phạm vi. Lỗi DB được inject tại ranh giới
client để kiểm chứng response và log an toàn, không cần tắt PostgreSQL.

Guard hiện có từ chối Supabase trước kết nối, pin và xác minh
`127.0.0.1:5432/novely_restore_test`. Cleanup trong finally kiểm tra không còn user,
profile, follow, review hoặc novel fixture. Không thay dữ liệu ứng dụng có sẵn;
sequence Local có thể tăng do INSERT fixture, không reset sequence/database.

## File thay đổi

- `backend/src/modules/users/users.repository.js` — mới, projection/query chỉ đọc.
- `backend/src/modules/users/users.service.js` — mới, lookup và mapping DTO/ownership.
- `backend/src/modules/users/users.routes.js` — mới, hai GET và session theo request.
- `backend/src/modules/auth/session.js` — mới, cookie parser dùng chung từ BE03.2.
- `backend/src/modules/auth/auth.routes.js` — import parser đã tách, giữ hành vi Auth.
- `backend/src/routes.js` — mount `/users`.
- `backend/user-tests/user-profile-read.test.js` — mới, test có phạm vi và cleanup.
- `backend/package.json` — thêm script `test:user-read`, không đổi dependency.
- `backend/README.md` — hướng dẫn API/kiểm thử.
- `docs/be03-3-user-profile-read-acceptance.md` — báo cáo này.

## Giới hạn và việc còn lại

- Không còn lỗi chặn nghiệm thu kỹ thuật Local trong phạm vi BE03.3.
- Chưa cutover Frontend/BFF hoặc nghiệm thu browser; source Next/UI giữ nguyên.
- Production vẫn dùng guard/quyền Foundation chỉ đọc genres. Chưa cấp quyền User read,
  không dùng endpoint mới với production; cần review grants/RLS/cutover riêng.
- Giữ đặc điểm source: username toàn số phân giải thành ID; `me` là username literal;
  không phân trang novels, không thêm thứ tự phụ khi timestamp bằng nhau.
- Express giải mã URL một lần; không lặp decodeURIComponent trên route param đã decode.
- Vercel deployment verification vẫn pending; không thay đổi trạng thái Vercel.
- Không thay schema, Production database/runtime role, không thêm dependency, không
  triển khai BE03.4, không commit/push. Cache Microsoft có sẵn giữ nguyên ngoài task.

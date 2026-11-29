# BE03.5b — Kích hoạt Auth/User Supabase Staging

Ngày 29/11/2026. Chỉ project novely-staging `bcttdqldlvqtmepxhxwz`.
Đã áp dụng đúng ba proposal được người dùng duyệt. **Nghiệm thu runtime PG17 PASS;
chưa sửa Next.js, chạy browser, bật Vercel hoặc commit/push.**

## Baseline và thay đổi đã thực hiện

- Audit lại qua TLS/CA/hostname được duyệt, BEGIN READ ONLY/ROLLBACK. Catalog, ACL,
  RLS, roles, function/event fingerprints và counts khớp hoàn toàn receipt đã review.
- PostgreSQL 17.12, Session Pooler aws-1-ap-northeast-1.pooler.supabase.com:5432,
  database postgres. Project GUC null; host/username suffix/ref và API project được pin.
- Tạo `novely_auth_staging`: LOGIN độc lập, NOINHERIT/NOSUPERUSER/NOBYPASSRLS,
  không CREATEROLE/CREATEDB/replication/membership/ownership; pool limit5.
- Column grants đúng manifest cho users/profiles/follows và SELECT novels/reviews;
  đúng **11 policies**, không thay RLS flags, trigger/schema nghiệp vụ hoặc quyền role khác.
- Mật khẩu ngẫu nhiên được tạo trong bộ nhớ, không in/log/Git, không dùng postgres
  làm runtime. Commit role trước, sau đó mới kiểm LOGIN/TLS/admission độc lập.
- Tạo bucket **avatars**, public=true, limit2097152, MIME PNG/JPEG/WebP; không thêm
  anonymous write policy hoặc bucket covers. Anonymous upload synthetic bị từ chối
  HTTP400. Bucket hiện rỗng sau cleanup; không upload/delete Production.

## Admission và môi trường

Mode `supabase-auth-staging` chỉ cho ref/host/role/database/port đã duyệt, strict TLS,
PGmajor17, timezoneUTC, timeout15s, read-write và search_path=pg_catalog,public,pg_temp.
Mỗi physical connection kiểm tra role flags/membership/ownership, exact21 tables,
column/table/sequence privileges, schemas, RLS/11 policy expressions, chín public
function fingerprints và binding ensure_rls đã review. Ngoại lệ duy nhất cho platform
SECURITY DEFINER event function đúng fingerprint, không bỏ check definer nói chung.

Quyền hiệu lực phải có schema USAGE **và** relation ACL: view thống kê extensions có
PUBLIC SELECT nhưng role không USAGE extensions, nên không thể truy cập; không cấp
USAGE/grants thêm để vượt gate. Ownership check chỉ xét đối tượng ứng dụng, không
nhầm temp objects với ownership nghiệp vụ khi PUBLIC TEMP được giữ như manifest.
PUBLIC TEMP không bị revoke toàn cục; test PG17 xác nhận pg_temp-last không che public.users.

Guard Foundation Production `verify-supabase.js` giữ nguyên; profile supabase vẫn
read-only genres. Không kết nối ghi Production. getPrisma đã nối verifier Staging
riêng, không fallback từ mode mới sang mode Production.

Hai file ngoài Git, ACL bảo vệ tương đương file runtime riêng đã có:

- `C:\Novely_Backups\novely-staging-runtime.env` — Express: runtime SQL role/password,
  TLS/CA, Staging Storage key/config, AUTH_SECRET riêng và CORS Local.
- `C:\Novely_Backups\novely-next-staging.env` — Next: API keys Staging, cùng AUTH_SECRET,
  backend URL Local; **không có SQL password hoặc credential quản trị**.

Không truyền NOVELY_STAGING_DB_PASSWORD vào hai env ứng dụng. Credential audit vẫn ở
file nguồn ngoài Git do người dùng cung cấp; không dùng file nguồn làm runtime env.
Backend/.env Local, env Production, secret Production và source Next không đổi.
Old-avatar deletion mặc định tắt; chỉ cleanup ảnh mới đã rollback chắc chắn hoặc
fixture do chính lượt test tạo. Việc bật xóa ảnh cũ cần phối hợp toàn bộ writer.

## Kiểm thử

**9/9 nhóm live PG17 PASS**, chạy HTTP Express + Prisma qua LOGIN runtime thật:

1. TLS/admission, health/ready.
2. Register/login/me, cookie và duplicate registration rollback.
3. PublicUserLegacy/ProfilePage với novels/reviews: published/private owner/draft.
4. Profile atomic update, duplicate email giữ dữ liệu trước lỗi.
5. Follow/unfollow, reciprocal và concurrent toggle, counters đúng trigger.
6. RLS chặn sửa profile người khác; SQL role/hash/direct counters/novels write/schema
   CREATE/sequence access bị từ chối bằng runtime role.
7. Upload avatar PNG synthetic thật lên Staging, profile/avatar concurrent.
8. Vi phạm DB sau profile write làm rollback, giữ ảnh hiện tại và cleanup ảnh mới.
9. PUBLIC TEMP + pg_temp-last, actor context không leak giữa transaction/pool.

Ngoài ra: **2/2 unit tests PASS** cho target/port/role/TLS denial, Foundation giữ
read-only và TLS phải verified trước query. Wiring thực tế getPrisma (không inject
client) và readiness qua env runtime đã PASS. Không chạy lại Foundation hoặc bộ không liên quan.

Admin chỉ seed/dọn synthetic novels/reviews/users theo ID do test vừa tạo, không làm
runtime HTTP. User/profile/follow/review/novel counts về đúng baseline sau cleanup;
Storage listing server-side xác nhận bucket rỗng. Không reset identity/database.
Smoke tái lập nằm ở `backend/staging-prep-tests/runtime.pg17.mjs`, không thuộc default
test glob, yêu cầu opt-in `NOVELY_STAGING_RUNTIME_SMOKE_APPROVED=BE035B-bcttdqldlvqtmepxhxwz`.
Đây là remote synthetic write test: chỉ chạy lại khi có lý do/ủy quyền tương ứng.

## Quy trình apply, lỗi đã xử lý và khôi phục

1. Fresh read-only baseline + kiểm bucket absent trước ghi; mọi mismatch dừng.
2. Apply SQL trong một transaction, marker target sau attestation bên ngoài; tạo
   NOLOGIN, grants/policies/settings, kiểm11 policies và sinh credential ngoài Git.
3. Đặt LOGIN/password và COMMIT. Chỉ sau COMMIT mới dùng connection độc lập kiểm LOGIN.
4. Admission/acceptance chưa đạt thì enablement=false; drain test connections,
   NOLOGIN, drop đúng11 policies, revoke đúng column/table/schema/CONNECT grants,
   DROP role. Không sửa bảng/dữ liệu nghiệp vụ hoặc role khác. Audit lại rồi mới thử lại.
5. Chỉ sau LOGIN admission PASS mới tạo bucket, test thực tế và đánh dấu ready.
   Nếu commit acknowledgement không rõ: đối soát role/policies bằng kết nối audit
   độc lập; không tự chạy lại CREATE hoặc giả định rollback. Bucket chỉ được xóa khi
   biết do lượt apply tạo và rỗng, không xóa ảnh người khác để ép khôi phục.

Đã thực sự kiểm chứng recovery: một transaction rollback trước commit do decoder
name[]; sau đó committed role bị gate ACL tính cả schema không truy cập từ chối.
Khôi phục role/policies/grants thành công bằng REVOKE tường minh trước apply lại.
Không dùng DROP OWNED vì quyền quản trị Supabase không tương đương superuser/SET ROLE.
Sau drop/recreate từng gặp 42704 ở kết nối Pooler; kết nối độc lập mới và toàn bộ
nghiệm thu sau đó PASS, không nới grants để xử lý lỗi này. Enablement chỉ được đánh
dấu ready sau khi LOGIN, kiểm thử live và cleanup đều thành công.

Template khôi phục có interlock và ROLLBACK mặc định:
`database/proposals/be03-5b-staging-controlled-recovery.sql`. Không chạy khi hệ thống
đang phục vụ request; phải drain pool và đối chiếu receipt trước khi phục hồi.

Receipts/code thực thi một lần giữ ignored tại backend/.local/integration-prep:
activation-before.json, activation.result.json, recovery.result.json,
runtime-exercise.result.json. Không chứa credential. Source admission lưu manifest
đã duyệt và policy readback không chứa dữ liệu người dùng.

## Giới hạn và bước tiếp

- Chưa triển khai năm adapter Next hoặc nghiệm thu browser; cần phạm vi duyệt riêng.
- RLS context và SELECT hash/draft dựa backend SQL role tin cậy, không cấp credential
  cho browser; DTO/published/owner rules tiếp tục ở Express như hợp đồng.
- Admission policy fingerprint từ PG17 đã apply: thay policy/function/ACL phải review
  lại và cập nhật baseline có kiểm soát, không bỏ gate để chạy được.
- Source env có password audit không được đưa vào ứng dụng. Giữ old-image cleanup off
  cho đến khi xác nhận các writer phối hợp. Không triển khai Vercel hay Production.

## File mới/sửa

- backend/src/config/database.js; backend/src/database/prisma.js.
- backend/src/database/verify-auth-staging.js.
- backend/src/database/staging-auth-plan.json; staging-auth-policies.json.
- backend/staging-prep-tests/admission-mode.test.js; runtime.pg17.mjs.
- database/proposals/be03-5b-staging-controlled-recovery.sql.
- backend/.env.example; backend/README.md.
- docs/be03-5b-staging-activation-acceptance.md.

Chưa commit/push. Cache Microsoft có sẵn ngoài task được giữ nguyên.

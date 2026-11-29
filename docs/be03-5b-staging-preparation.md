# BE03.5b — Chuẩn bị Supabase Staging để review

Ngày 29/11/2026, branch feature/auth-user, bắt đầu từ BE03.5a `85b49cd`.
**Đã audit chỉ đọc; chưa tạo runtime role, grants/policies, bucket hoặc bật mode mới.**
Không sửa Next, Production, Vercel hoặc commit/push.

## 1. Bằng chứng live và credential

Đọc trực tiếp `C:\Novely_Backups\novely-staging-integration.env` trong bộ nhớ,
không xuất key/password. File có publishable URL/key, modern server secret key;
sau đó nhóm bổ sung NOVELY_STAGING_DB_PASSWORD cho audit.

| Kiểm tra | Kết quả |
| --- | --- |
| Project URL | Canonical bcttdqldlvqtmepxhxwz.supabase.co, novely-staging, khác Production |
| Publishable key | GET auth/v1/settings HTTP 200 |
| Server key | GET rest/v1/ HTTP 200, có users/profiles/follows/novels/reviews |
| Storage API | GET storage/v1/bucket HTTP 200, 0 bucket |
| avatars | HTTP 400 BUCKET_NOT_FOUND; **cần duyệt tạo**, chưa tạo |
| PostgreSQL | Live **17.12 / 170012**, database postgres/current_user postgres |
| Đích SQL | aws-1-ap-northeast-1.pooler.supabase.com:5432, username postgres.bcttdqldlvqtmepxhxwz |
| TLS | Client stream encrypted/authorized, CA D:\prod-ca-2021.crt, rejectUnauthorized và hostname verification bật |
| Audit transaction | BEGIN READ ONLY, transaction_read_only=on, kết thúc ROLLBACK |
| Project GUC | NULL qua Pooler; không coi GUC trống là chứng minh project. Đối chiếu host/username đã duyệt và API project riêng |
| pg_stat_ssl | false trên hop PostgreSQL; TLS client→Session Pooler được kiểm tra trực tiếp và hợp lệ |
| Catalog | Đúng 21 bảng; năm bảng users/profiles/follows/novels/reviews RLS ON, FORCE OFF |
| Policies/role | 0 policy hiện có; chưa có role Novely runtime |
| Dữ liệu aggregate | users=2, profiles=2, follows=1, novels=1, reviews=1; không xuất row dữ liệu |
| Trigger | trg_follows_count SECURITY INVOKER, fingerprint đã lưu |

Audit SQL: [be03-5b-staging-audit.sql](../database/checks/be03-5b-staging-audit.sql).
Metadata đầy đủ và kết quả API nằm trong `backend/.local/integration-prep/`
(`staging-api-audit.result.json`, `staging-pg17-audit.result.json`), đã Git ignore.
Không có credential trong metadata/audit SQL.

Đã tự sinh AUTH_SECRET Staging 48 random bytes/base64url và bổ sung vào **cùng file
env ngoài Git**. Đã kiểm tra ≥32 ký tự, khác AUTH_SECRET Production, không đổi secret
Production. Chưa chép secret vào source, env Local của ứng dụng hoặc log.

Không còn thiếu credential để audit metadata. Tài khoản postgres audit có CREATEROLE
và sở hữu năm bảng, nhưng **không dùng làm runtime**. NOVELY_STAGING_DB_PASSWORD là
credential quản trị tạm; không nạp nguyên file này vào Next/Express khi chạy browser.
Sau phê duyệt, tạo env runtime riêng theo whitelist, loại biến password audit.

## 2. Grants/RLS đề xuất — chưa áp dụng

SQL review: [be03-5b-staging-auth-user-role.sql](../database/proposals/be03-5b-staging-auth-user-role.sql).
Tên đề xuất: **novely_auth_staging**, khác role Production novely_backend.

Draft có BEGIN/ROLLBACK, NOLOGIN, không password/COMMIT. Marker approval mặc định
chưa đặt làm script dừng trước DDL. Marker chỉ là interlock, không chứng minh project;
executor tương lai vẫn phải pin hostname/username/CA/TLS và đối chiếu project như audit.
Không cung cấp lệnh apply tại bước review này.

Role không superuser/BYPASSRLS/CREATE DB/CREATE ROLE/replication/ownership/membership;
CONNECT postgres, USAGE public, pool limit 5. Chỉ column grants cần thiết:

| Bảng | Scope |
| --- | --- |
| users | SELECT id/username/email/hash/role/level/created_at/counters; INSERT username/email/hash; UPDATE username/email/updated_at và hai counters để trigger chạy |
| profiles | SELECT/INSERT các field hồ sơ + user_id; UPDATE avatar/bio/birthday/gender/phone_number/fb_link, không user_id/DELETE |
| follows | SELECT/INSERT follower_id/follow_id/created_at, DELETE; không UPDATE/TRUNCATE |
| novels | **Chỉ SELECT** novel_id/author_id/title/slug/description/cover_url/status/count_chapter/published/updated_at/last_chapter_at |
| reviews | **Chỉ SELECT** review_id/user_id/novel_id/rating/content/created_at |

Không GRANT ALL, không thêm sequence grants, không cấp quyền bảng khác hoặc storage
schema. Prisma follows.create thực tế gửi created_at nên cột đó có trong INSERT.
Registration giữ INSERT ba cột qua Prisma parameterized SQL của BE03.5a.

11 policies, chỉ TO role mới. Giữ RLS đã bật, không FORCE/tắt RLS, sửa trigger/function,
đổi owner, quyền Next/anon/authenticated/service_role hoặc default ACL. Write profiles/
follows theo context novely.actor_id do server đặt LOCAL trong transaction; users
UPDATE chỉ actor hoặc trigger, WITH CHECK ngăn direct counter edits. Actor context
không lấy từ browser, và không phải biện pháp chống người đã nắm credential SQL.

Read policies cho **backend SQL role tin cậy** đọc các cột cần thiết, gồm hash cho login
và draft novels để phục vụ chính chủ. Không dùng các policy này cho anon/browser.
Quyền riêng tư, published/owner filter và lọc reviews sau LIMIT vẫn do DTO/query Express
hiện có. Không hứa column masking PII ở tầng RLS.

Draft dừng nếu PG version, role tồn tại, 21 bảng/RLS/owner/policies hoặc trigger hashes
khác audit. Không tự sửa quyền rộng để vượt gate. Sau duyệt phải audit effective PUBLIC,
membership, column grants, 11 expressions và chạy LOGIN role thật trên PG17 trước COMMIT/
enablement được duyệt; role/password runtime sẽ tự sinh và lưu ngoài Git, không cần
người dùng gửi một password runtime thủ công.

## 3. Admission mode riêng: phương án, chưa triển khai/bật

Manifest review: [be03-5b-staging-admission-plan.json](../database/proposals/be03-5b-staging-admission-plan.json).

Mode đề xuất `DATABASE_PROFILE=supabase-auth-staging` chỉ chấp nhận ref bcttdqldlvqtmepxhxwz,
host aws-1-ap-northeast-1.pooler.supabase.com, port 5432, database postgres và role
novely_auth_staging; user Pooler `<role>.<staging-ref>`, Prisma transition.
TLS certificate/hostname/CA bắt buộc, PG major17, timeout15s, timezoneUTC, tối đa5 connection.

Startup/read-write config và catalog admission phải kiểm tra:

- Exact target/role flags, không ownership/membership, đúng 21 bảng.
- Exact allowlist column/table rights và RLS/policy expressions của năm bảng; chặn
  quyền ứng dụng khác/schema CREATE, sequence privilege hoặc thêm definer lạ.
- `default_transaction_read_only=off` **chỉ trong mode Staging mới**, giữ probe health READ ONLY.
- `search_path=pg_catalog,public,pg_temp` trên từng physical connection; không extensions/
  `$user` trong path. Kiểm tra context không lưu giữa transaction/pool.

**Guard Production giữ nguyên:** profile supabase hiện vẫn Foundation read-only genres.
Không thêm nhánh cho Production vào mode mới hoặc mở allowlist cũ. Hiện code chưa nhận
mode đề xuất này: đặt vào env bây giờ sẽ fail closed, không tự thành quyền write.

### Hai khác biệt live so với Local BE03.5a

1. Database Staging có PUBLIC CONNECT/TEMP. Không thể DENY riêng một role khi privilege
   vẫn được PUBLIC cấp. Không đề xuất revoke PUBLIC toàn cục làm ảnh hưởng role khác.
   Phương án giữ baseline TEMP nhưng pin **pg_temp cuối path** để trigger invoker không
   bị temp.users che public.users. Test Local đã tạo temp.users giả, thực thi follows
   và xác nhận counters public tăng đúng, temp data giữ nguyên. Cần review rõ khác biệt
   này với Local cũ vốn deny TEMP. Mô hình vẫn tin backend giữ credential và không SET
   search_path/context tùy ý theo dữ liệu client.
2. Có PUBLIC EXECUTE SECURITY DEFINER `public.rls_auto_enable()` trả event_trigger,
   owner postgres, search_path=pg_catalog. Body SHA-256
   `325ae266d9b166715ef5230ceaf7ff9d523e483cf5610dfb9779ab3f183f4af9`
   khớp review BE02.4; full definition hash và binding ensure_rls/ddl_command_end/tags
   đã lưu manifest. Đề xuất ngoại lệ **duy nhất** cho đúng event function/hash/binding;
   mọi definer khác fail closed. Không dùng ngoại lệ này trong guard Production,
   không bỏ kiểm tra definer nói chung hoặc revoke quyền platform tùy tiện.

Các invoker functions PUBLIC hiện có cũng được ghi fingerprint; runtime không có DML
ngoài allowlist và không CREATE/TRIGGER/DDL public. Thay trigger/policy/ACL cần re-audit,
không coi receipt audit hiện tại là cho phép mọi thay đổi tương lai.

## 4. Storage và env để duyệt

[Storage plan](../database/proposals/be03-5b-staging-storage-plan.json): tạo **chỉ avatars**
trong novely-staging, public=true để tương thích public URL hiện tại, file_size_limit
2097152, MIME PNG/JPEG/WebP. App vẫn kiểm magic bytes và tổng request3MiB. Không thêm
anon write/list policy, không grant storage schema cho PostgreSQL role; upload/delete
qua adapter server secret với key actor/UUID và upsert:false. Không tạo covers ngoài scope.
Chưa tạo bucket hoặc upload/delete object; key đọc hợp lệ chưa thay thế write smoke sau duyệt.
Old-image deletion giữ mặc định off cho đến khi mọi avatar writer phối hợp/cutover.

Env mong muốn, chỉ ghi template/metadata ở đây:

| Server | Setting |
| --- | --- |
| Next | NEXT_PUBLIC_SUPABASE_URL=https://bcttdqldlvqtmepxhxwz.supabase.co; publishable/server keys Staging; AUTH_SECRET Staging đã sinh; backend URL Local server-only sau duyệt adapter |
| Express | DATABASE_PROFILE=supabase-auth-staging **sau khi code/admission được duyệt**; SUPABASE_PROJECT_REF=bcttdqldlvqtmepxhxwz; SUPABASE_DB_HOST=aws-1-ap-northeast-1.pooler.supabase.com; SUPABASE_DB_ROLE=novely_auth_staging |
| Express DB | DATABASE_URL của role mới, port5432/database postgres/schema public; DATABASE_CA_FILE=D:/prod-ca-2021.crt; không dùng password postgres audit |
| Express Storage | SUPABASE_STORAGE_PROJECT_REF cùng ref; SUPABASE_STORAGE_URL cùng canonical origin; SUPABASE_STORAGE_SECRET_KEY lấy server key Staging ngoài Git; không bật DELETE_OLD |
| Chung | Cùng AUTH_SECRET Staging, khác Production; CORS_ORIGINS đúng localhost3000/3100; cookie HS256 novely_session/TTL1–30 ngày/HttpOnly/Lax/Path theo BE03.1 |

Đề xuất tạo riêng `C:\Novely_Backups\novely-staging-runtime.env` cho Express và
`C:\Novely_Backups\novely-next-staging.env` cho Next sau review. Chỉ copy whitelist cần
thiết từ nguồn credential; không truyền NOVELY_STAGING_DB_PASSWORD quản trị vào app.
Giữ nguyên Downloads\.env Production và novely-backend-runtime.env Production.
Không chạy browser với Next env Production hoặc ghép Next Staging với Express dataset Local.

## 5. Kiểm thử và điều kiện còn lại

| Bài | Kết quả |
| --- | --- |
| API/Storage metadata Staging, TLS+SQL PG17 audit READ ONLY | PASS; avatars absent được ghi nhận, không phải bucket-ready |
| `npm.cmd run test:staging-prep --prefix backend` | **PASS 5/5**: novels/reviews grant projections, private/published DTO, cấm writes/cột ngoài scope, TEMP shadowing và draft interlock |
| `npm.cmd run test:integration-prep --prefix backend` | **PASS 17/17** regression helper mặc định ba bảng và Storage intercept |

Test role giới hạn dùng database Local tạm, chỉ copy metadata; fixture synthetic,
DB/role/temporary objects được cleanup và source metadata không đổi. Local là PG18.3:
test mới **chưa thay thế** PG17 restricted LOGIN/DML/rollback/concurrency smoke sau
phê duyệt grants. Live PG17 hiện mới audit READ ONLY, không chạy test ghi.

Cần duyệt trước bước tiếp:

1. Role/column grants/11 policies trong SQL draft; phạm vi SELECT novels/reviews.
2. Admission mode Staging riêng, gồm baseline PUBLIC TEMP + pg_temp-last và ngoại lệ
   event trigger có fingerprint, giữ nguyên Production guard.
3. Tạo bucket avatars theo JSON plan và provisioning credential/runtime env ngoài Git.
4. Sau apply được duyệt: LOGIN PG17 allow/deny, synthetic rollback/concurrency/avatar
   smoke và cleanup; rồi mới duyệt/triển khai năm adapter Next của BE03.1/BE03.5a.

Không cần cung cấp thêm password/API key cho bước audit hiện tại. Runtime password
sẽ tự sinh sau phê duyệt, không dùng lại password admin. Chưa tự áp dụng bước nào trên.

## File thay đổi

- `database/checks/be03-5b-staging-audit.sql` — audit chỉ đọc, đã chạy trên PG17.
- `database/proposals/be03-5b-staging-auth-user-role.sql` — draft có interlock/ROLLBACK, chưa chạy cloud.
- `database/proposals/be03-5b-staging-admission-plan.json` — manifest phương án, disabled/chưa implement.
- `database/proposals/be03-5b-staging-storage-plan.json` — bucket plan chưa áp dụng.
- `backend/integration-prep-tests/helpers/limited-local.js` — opt-in clone thêm read tables/TEMP; defaults cũ giữ nguyên.
- `backend/staging-prep-tests/read-scope.test.js` — Local kiểm chứng scope và an toàn proposal.
- `backend/package.json` — test:staging-prep, không dependency/lockfile mới.
- `backend/README.md` — liên kết trạng thái chuẩn bị.
- `docs/be03-5b-staging-preparation.md` — tài liệu này.

Ngoài Git: metadata receipts ignored và AUTH_SECRET mới trong file Staging ngoài Git.
Không sửa Next/runtime Production guard, không thay đổi quyền/data cloud, không Vercel,
không commit/push. Cache Microsoft có sẵn giữ nguyên ngoài task.

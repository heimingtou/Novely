# Novely — Backend BE01–BE06 handover

## Trạng thái bàn giao

BE01–BE06 đã nghiệm thu Local/Staging/browser; source có thể dùng để phát triển
BE07–BE10. Production candidate **PENDING**, chưa deploy Express hoặc cutover
Next. Không coi local candidate PASS là activation-ready. Website hiện tại
https://novely-two.vercel.app, chatbot và dữ liệu Production phải được bảo toàn.

Điểm bắt đầu: `backend/src/routes.js` → module routes/service/repository trong
`backend/src/modules/`; dùng chung session/Origin, actor context, Prisma singleton,
transaction và admitted pool. JavaScript/Express5/Prisma7/PostgreSQL/jose/bcryptjs/
Zod, dependencies đã khóa trong `backend/package-lock.json`.

## Chạy ngay trên máy thành viên

Node≥24, npm≥10; các lệnh dưới từ root. Windows có thể dùng `npm.cmd` thay npm.

```powershell
npm ci
npm ci --prefix backend --include=dev
npm run build --prefix backend
```

Backend build chỉ generate Prisma transition client offline, không có datasource
URL trong build config, không migration/introspect/connect DB. Generated client
`backend/src/generated/prisma-transition` ignored: mỗi máy/build phải generate,
không lấy từ Git hoặc copy secrets vào artifact.

**Đường nhanh cho full-stack:** nhận env Staging qua kênh riêng từ team lead,
dùng `.env.staging.example` và `backend/.env.staging.example` làm danh mục. Không
copy `.env` Production trong Downloads để test. Các file đã dùng trên máy bàn giao:

- Express: `C:/Novely_Backups/novely-staging-runtime.env`.
- Next: `C:/Novely_Backups/novely-next-staging.env`.

Hai terminal, thay absolute paths bằng file ngoài Git trên máy mình:

```powershell
node --env-file=C:/Novely_Backups/novely-staging-runtime.env backend/src/server.js
node --env-file=C:/Novely_Backups/novely-next-staging.env node_modules/next/dist/bin/next dev -p 3000
```

Mở http://localhost:3000; liveness http://localhost:4000/api/v1/health,
readiness http://localhost:4000/api/v1/health/ready phải200 sau admission. Không mở
nhiều Express/test pools cùng Staging LOGIN limit5. Dùng synthetic accounts/truyện
của nhóm mình và dọn theo ID/ownership; bảo toàn manual data và genres5/6. Browser
cần cùng AUTH_SECRET và cùng hostname localhost cho session. Không log env/cookies.
Dùng terminal sạch: process env có sẵn ưu tiên hơn --env-file, và backend/.env
có thể bổ sung biến còn thiếu. Kiểm profile/project bằng cấu hình không chứa
secret trước khi chạy; không trộn env Production/Local/Staging.

**Phát triển PostgreSQL Local:** `backend/.env.example` mô tả profile `local`
19 bảng Foundation và `local-transition` 21 bảng ở `127.0.0.1:5432/novely_restore_test`.
BE03–BE06 cần transition schema/client và quyền đã chuẩn bị; không dùng blueprint
19 bảng thay migration21. Local Library/Social chỉ opt-in flags sau khi security
SQL đúng checkpoint đã được chuẩn bị trên DB synthetic. Cách bootstrap hiện có:
[backend Prisma](backend/prisma/README.md), [BE02.4 runbook](docs/supabase-deployment-runbook.md),
[BE05 contract](docs/be05-1-library-reading-contract.md), [BE06 Local](docs/be06-2-to-4-social-interaction-acceptance.md).
Không tự restore dump Production để tạo dataset chia sẻ. Nếu chưa có Local clone,
dùng Staging được cấp ở trên để bắt đầu; đề nghị team lead cấp synthetic Local
clone theo quy trình đã review. Không chạy `db push`, reset hoặc schema.sql lên cloud.
Riêng baseline19 cần `npm run db:generate --prefix backend` với cấu hình Local đã
duyệt; lệnh build bàn giao chỉ generate transition21, không tự tạo baseline DB.

## API contracts và evidence chính thức

Base `/api/v1`; health không phải admission approval. DTO/error/validation chi tiết
trong contracts, không định nghĩa lại dựa vào README cũ.

| Module | Phạm vi | Contract | Evidence cuối |
| --- | --- | --- | --- |
| Foundation | TLS, Prisma, pool, health/ready | [BE02.5](docs/be02-5-supabase-integration.md) | [PC01 source integration](docs/pc01-source-integration.md) |
| Auth/User | 4 Auth +2 User reads +profile update/follow | [BE03.1](docs/be03-1-auth-user-contract.md) | [BE03 browser](docs/be03-5b-browser-auth-user-acceptance.md) |
| Novel/Chapter | 17 public/catalog/Writer APIs | [BE04.1](docs/be04-1-novel-chapter-contract.md) | [BE04.7 browser](docs/be04-7-novel-chapter-browser-acceptance.md) |
| Library/Reading | 5 bookshelf +5 reading APIs | [BE05.1](docs/be05-1-library-reading-contract.md) | [BE05.6 browser](docs/be05-6-library-reading-browser-acceptance.md) |
| Social | 17 likes/comments/reviews/views APIs | [BE06.1](docs/be06-1-social-interaction-contract.md) | [BE06.6 browser](docs/be06-6-social-interaction-browser-acceptance.md) |

JWT HS256/cookie novely_session, TTL1/30 ngày; actor/role xác minh lại từ DB,
không tin viewerId/role từ client. Mutation kiểm Origin, private responses no-store.
Register mới tối đa72 UTF-8 bytes; login giữ tương thích hash cũ. Unknown commit:
reconcile bằng read, không tự retry mutation. CAS giữ nguyên microsecond version;
reading_status NULL không chuyển thành mặc định. Chapters.content đồng bộ bằng
trigger legacy; không ghi đúp/increment counter hai lần. Không import demo/local
storage chưa rõ chủ sở hữu. Upload phải qua adapters đã duyệt, không tùy ý URL/key.

## Deployment độc lập hosting

Contract cấu hình: [backend/deployment.json](backend/deployment.json). Đây là
spec để operator map vào hosting, không phải runner hoặc file app tự đọc.

1. Working directory `backend`, Node≥24/npm≥10. `npm ci --include=dev` →
   `npm run build` → tùy chọn `npm prune --omit=dev` → `npm start`.
2. Artifact gồm backend/src (cả generated transition client), node_modules runtime,
   prisma.production.config.mjs/schema khi build cần, backend/scripts/sql và
   `database/proposals/pc02-production-access.sql`, `pc02-production-recovery.sql`
   ở đúng relative paths từ repo root. Verifier đọc SQL bytes lúc admission;
   không đóng gói chỉ riêng src/server.js hoặc đổi EOL các SQL được hash.
3. Inject secrets từ secret store/external env; không ship backend/.env hoặc env
   Next. PORT do hosting cấp; server.listen hiện bind unspecified address, không
   khóa localhost. TLS terminate ở reverse proxy/HTTPS origin đã review.
4. Một replica/Node process/singleton pool5. Không cluster/autoscale/rolling overlap.
   Drain/stop tiến trình cũ trước process mới; nhận SIGTERM, cho shutdown≥20s
   (runtime drain budget10s). Không đổi timeout/pool để che lỗi readiness.
5. Liveness `/api/v1/health`; traffic gate `/api/v1/health/ready`200,503 lúc
   admission/cold/repair thất bại. Startup grace60s, probe mỗi15s/timeout5s là
   đề xuất operator, không thay admission6s/acquisition12s/execution5s. Không gửi
   traffic chỉ vì listen/liveness200. Không expose readiness internals/secrets.
6. Trong verification window ingress private/health-only; CORS/Origin không thay
   access boundary. Giữ website cũ cho đến Backend PASS và approval frontend riêng.
   Không tự merge main vì có thể kích hoạt Vercel deployment.

### Danh mục environment variables

| Thành phần | Biến/config bắt buộc |
| --- | --- |
| Express common | NODE_ENV, PORT, CORS_ORIGINS, AUTH_SECRET |
| PostgreSQL | DATABASE_PROFILE, DATABASE_URL, DATABASE_CA_FILE; SUPABASE_PROJECT_REF, SUPABASE_DB_HOST, SUPABASE_DB_ROLE với Supabase |
| Avatar | SUPABASE_STORAGE_PROJECT_REF, SUPABASE_STORAGE_URL, SUPABASE_STORAGE_SECRET_KEY |
| Cover | SUPABASE_COVER_STORAGE_PROJECT_REF, SUPABASE_COVER_STORAGE_URL, SUPABASE_COVER_STORAGE_SECRET_KEY |
| Next BFF | NOVELY_BACKEND_URL, CORS_ORIGINS, AUTH_SECRET; NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY |
| Next Production bổ sung | NOVELY_INTEGRATION_PROFILE=production, NOVELY_BACKEND_ALLOWED_ORIGINS chứa exact HTTPS origin đã duyệt |

Production templates: [Express](backend/.env.production.example), [Next](.env.production.example).
Staging: [Express](backend/.env.staging.example), [Next](.env.staging.example).
Chỉ URL/publishable key được public. PostgreSQL credential, AUTH_SECRET và API
secret keys server-only. Không dùng postgres/PAT/admin audit credential làm runtime.
Giữ AUTH_SECRET Production hiện có trùng Next/Express; không rotate ngầm. CA là file
mount tin cậy, không tắt verify-full/hostname. Các biến chatbot đã deploy giữ nguyên;
Next root `.env.example` vẫn là danh mục provider hiện tại, không thay bằng env backend.
Old image deletion để OFF, Production buckets giữ2MiB, app cover768000 bytes.

## Quy trình tiếp tục BE07–BE10

Tạo branch task từ source integration đã review; không merge main/deploy ngầm.
Đọc AGENTS và contract module trước khi code. Với Next, đọc guide tương ứng trong
node_modules/next/dist/docs trước sửa. Chốt phạm vi/DTO/quyền và hỏi approval khi
cần schema/grants/cloud writes; không tự coi Forum demo là backend đã hoàn thành.

Tái sử dụng repository/service/router, session, actor context, transactions và
transport hiện có. Thêm module có endpoint/path rõ, không blanket mount auth lên
public routes. Không nới admission cũ cho quyền mới: chuẩn bị profile/delta/recovery
riêng, own-only RLS và exact manifests. Không sửa trigger/counter ngoài workflow.
Local tests dùng restricted LOGIN/synthetic fixture, cleanup finally; test thay
đổi +regression liên quan, không lặp toàn bộ Foundation hoặc dùng Production fixtures.
Review diff/secrets/SQL LF và acceptance report trước commit. BE07–BE10 chưa được
implement hoặc phê duyệt bằng tài liệu bàn giao này.

## Checklist Production duy nhất — không cản commit local

Kết quả mới nhất và các quyết định cần xác nhận:
[FINAL PRODUCTION PREPARATION](docs/final-production-preparation.md).
Backup public21/verified Local restore đã PASS; Metrics M1/M2 đã thực hiện theo
approval, memory gate chưa đạt. Các dòng mô tả proposal ban đầu dưới đây được
cập nhật bởi báo cáo tổng hợp đó; không coi capacity pending là blocker commit.

| Gate chưa xong | Đường xử lý ngắn nhất |
| --- | --- |
| Independent baseline/trust review | Review [PC02.3A candidate](docs/pc02-3a-blocker-resolution.md) và [inventory](database/proposals/pc02-3a-candidate-review.json): CLI provenance, exact management edge, source-derived4 CHECKs, six-function rule và SQL hashes; reviewer độc lập mới cập nhật trusted plan |
| Capacity/memory | Đã có Nano/60/reserve3/pool15/client200 và Dashboard7–9 connections; visual peak<15 chưa exact, memory commitment1.2GB SEVERE. Duyệt M1 Metrics GET trước, M2 sampling tùy chọn ở report9.10; chưa gọi API/đọc key. Thiếu Supavisor metrics không coi là0; cần headroom/resource evidence, không bắt buộc nâng gói |
| Backup/verified restore | Approval riêng fresh consistent backup và restore Local có guard, fingerprints/catalog/sequence verification; chưa thực hiện |
| Hosting/ingress/secret delivery | Chọn exact HTTPS origin, một process/pool5/no overlap, ingress private lúc verification; giữ BFF PENDING_HOSTING_SELECTION tới khi chốt |
| Activation/cutover | Theo [PC02.3 runbook](docs/pc02-3-production-cutover-runbook.md): fresh preflight (hai missing statistics vẫn zero-view), controlled apply/audit/recovery, runtime LOGIN/readiness/Storage compatibility và approval switch BFF/Vercel riêng |

Trusted manifest giữ PENDING cho đến khi đủ evidence. Candidate không tự học hashes
hoặc bật qua env. Không gộp quyền backup/apply/deploy vào approval READ ONLY.

## Evidence sử dụng khi bàn giao

BE01–BE06 và browser evidence ở các reports trên; PC02.3A final119 targeted tests
PASS và219 RO1 tests được tái sử dụng, chưa rerun khi chỉ sửa documentation/build
alias. Historical activation failures vẫn giữ để tra root cause; final Staging
Social enablement xem BE06.5d. Không đưa receipts/log/data vào Git.


### Render Free candidate (02/12/2026)

See [deployment and approval checkpoint](docs/render-free-production-preparation.md).
Production only: pool1 per instance, global role limit2 for deployment overlap;
Local/Staging unchanged. Root `render.yaml` uses Free/manual deployments and
health-only ingress by default. Independent manifest/budget review is pending.
Do not copy the historical pool5/no-overlap proposal into Render settings.

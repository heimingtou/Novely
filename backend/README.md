# Novely Backend — BE01–BE06

Hướng dẫn chính: [BACKEND_HANDOVER.md](../BACKEND_HANDOVER.md).
BE03 Auth/User, BE04 Novel/Chapter, BE05 Library/Reading và BE06 Social đã nghiệm
thu Local/Staging/browser. Production runtime vẫn là candidate PENDING.

Từ repository root, Node≥24/npm≥10:

```powershell
npm ci --prefix backend --include=dev
npm run build --prefix backend
node --env-file=C:/Novely_Backups/novely-staging-runtime.env backend/src/server.js
```

Lệnh cuối minh họa env Staging đã duyệt trên máy bàn giao; thành viên dùng file
riêng ngoài Git được team lead cung cấp. Build chỉ generate transition client,
không connect database/migration. Không chạy song song pools cùng runtime LOGIN5.

- Health: `/api/v1/health`; traffic/readiness gate: `/api/v1/health/ready`200.
- Env templates: [.env.example](.env.example), [.env.staging.example](.env.staging.example),
  [.env.production.example](.env.production.example). Không có credentials trong templates.
- [Provider-neutral deployment contract](deployment.json): map vào hosting đã chọn,
  không auto-deploy. Build trước khi prune devDependencies; artifact giữ generated
  client và SQL files theo relative paths.
- [API contracts và reports BE03–BE06](../BACKEND_HANDOVER.md#api-contracts-và-evidence-chính-thức).
- [Production checklist duy nhất](../BACKEND_HANDOVER.md#checklist-production-duy-nhất--không-cản-commit-local).

Local Foundation dùng19 bảng; BE03–BE06 dùng transition21 bảng và matching security
setup. Các flags Local không thay grants/RLS/admission. Thư viện/profile/reading
private theo actor context. Register mới giới hạn72 UTF-8 bytes, login cũ tương
thích; không expose password hash/JWT qua DTO. Không retry mutation unknown commit.
Giữ trigger đồng bộ content/counters; old-image deletion OFF.

Chỉ chạy test module mình sửa, theo handover; không chạy activation harness hoặc
đổi runtime env/cloud để test PASS. BE07–BE10 chưa triển khai.

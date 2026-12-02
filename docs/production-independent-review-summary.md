# Novely — Independent review checkpoint

> Historical packet at commit4232261. Owner review now replaces the independent
> review requirement; no other team member/name is required. See
> [current authority, evidence and activation result](production-owner-activation.md).

Ngày 02/12/2026. Candidate trên `integration/backend-be01-be06`.
**PENDING independent approval; chưa activation/deploy.** Người dùng đã chấp nhận
Render Free candidate và evidence 83/83 targeted tests PASS để xuất bản source.
Approval này không thay thế attestation, budget approval hoặc quyền thực thi SQL.

## Reviewer cần xác nhận

| Phạm vi | Nội dung bắt buộc |
| --- | --- |
| Source/provenance | Pin commit được xuất bản và artifact hashes; phân biệt source hiện tại với SHA/timestamp của receipts lịch sử |
| Baseline | Production `sctbtzvlzrhrhqveceln`, PG17, 21 bảng; giữ `genres.description`, NULL legacy, lifetime/daily views và hai statistics rows còn thiếu theo điều kiện lazy initialization đã phân tích |
| Canonicalization | Chấp nhận bốn CHECK forms đã đối chiếu source; sáu legacy functions chỉ chuyển CRLF/LF theo predicate Production, giữ raw hashes/provenance |
| Trust | Xác nhận provenance/lifecycle của CLI administrative identity; exact attributes, grantor/memberships và mọi untrusted capability path; không blanket whitelist theo tên |
| Management edge | Chỉ edge mới `postgres → novely_runtime_prod`, grantor `supabase_admin`, ADMIN=true, INHERIT=false, SET=false; không outgoing membership |
| SQL delta | Role riêng, 156 column privileges, 13 DELETE grants, 44 policies mới, 7 workflows; zero sequence rights, không INSERT novels trực tiếp/UPDATE users.role/counters |
| Preservation/recovery | Giữ grants/policies/platform objects và `novely_backend` read-only; inverse chỉ net-new objects, không broad REVOKE/DROP OWNED/CASCADE |
| Backup | Chấp nhận public-schema backup/Local restore PASS và freshness cho activation window; không coi đây là full-project/Storage backup |

Nguồn review:

- [Attestation candidate](../database/proposals/final-production-attestation-candidate.json):
  candidate bindings, receipt references, backup và trust evidence; reviewer null,
  activation false.
- [SQL inventory](../database/proposals/pc02-3a-candidate-review.json): historical
  reviewed hashes và current candidate hashes tách riêng.
- [Access](../database/proposals/pc02-production-access.sql),
  [recovery](../database/proposals/pc02-production-recovery.sql),
  [preservation recipe](../backend/scripts/sql/production-preserved-security.sql).
- [Trusted plan đang PENDING](../backend/src/database/production-plan.json),
  [runbook](pc02-3-production-cutover-runbook.md) và
  [báo cáo Render đầy đủ](render-free-production-preparation.md).

Reviewer ghi tên, thời điểm, source commit/artifact inventory, receipt hashes,
các nội dung được chấp nhận và hạn chế vào receipt có chữ ký/xác nhận ngoài Git.
Không dùng live hashes làm baseline tự động. Sau approval hợp lệ mới chuẩn bị
thay đổi trusted manifest có review riêng và fresh drift gates trong apply window.

## Budget pilot cần owner/reviewer duyệt riêng

Một service Free, một Node process/instance, pool1; tính cả hai instance khi
redeploy, **aggregate tối đa2 sessions, role connection limit2**. Auto-deploy Off,
deploy policy Wait; không thêm runtime/probe pools hoặc deployment chồng nhau.
Acquisition/admission/execution giữ 12s/6s/5s. Local/Staging giữ nguyên.

Ordinary connection ceiling57; với margins đề xuất10 database/20 shared clients:
other database allocations ≤45, other shared-client allocations ≤178. Đây là
budget đề xuất, không phải headroom đã đo đủ. Memory commitment đã quan sát
100,10–101,32% limit; shared Supavisor usage/peak chưa xác minh. **Không đánh dấu
capacity/memory PASS.** Cần owner/reviewer chấp nhận rõ pilot có các hạn chế này
hoặc tiếp tục giữ activation đóng.

Pilot đề xuất: một tester/browser, một mutation tại một thời điểm, 15 phút có
người giám sát. Dừng khi admission drift, vượt overlap/budget, connection errors,
readiness lỗi lặp lại sau wake, transaction errors, OOM mới, memory/swap xấu đi,
sai privacy/counters hoặc unknown commit. Suspend candidate ngay; reconcile
read-only, không replay mutation hoặc compensate counter. Env `closed` cần
redeploy nên không thay thế thao tác suspend khẩn cấp.

## Render Free — hướng dẫn ngắn

Chỉ tạo service sau attestation, budget và execution approval. Cần tài khoản có
quyền GitHub repository; chọn Free/no payment method để tránh phí overage.

1. New → Web Service, repo `heimingtou/Novely`, branch integration, pin reviewed
   commit. Node24, Singapore, Root Directory trống; không merge main.
2. Build: `npm ci --prefix backend --include=dev && npm run build --prefix backend && npm prune --prefix backend --omit=dev`.
3. Start: `npm start --prefix backend`; Auto-Deploy Off; health check
   `/api/v1/health/ready`; shutdown20s. Không migration/seed trong build/start.
4. Dùng [render.yaml](../render.yaml) và
   [env template](../backend/.env.production.example). Upload CA đúng bytes vào
   `/etc/secrets/prod-ca-2021.crt`. Chỉ runtime credential, AUTH_SECRET hiện có và
   Storage keys server-only; không đưa admin credential vào ứng dụng.
5. Giữ `PRODUCTION_BUSINESS_INGRESS=closed`. Sau full runtime admission và
   health/ready200, chỉ mở pilot khi có traffic approval. Record HTTPS origin
   thực được Render cấp, không dùng wildcard/domain giả.

Render sleep/cold start được chấp nhận cho demo; BFF Production timeout90s,
không retry mutation. Vercel duration và main mới vẫn cần review trước frontend
cutover. Giữ website/chatbot hiện tại, không switch Vercel hoặc merge main trong
checkpoint này. Không nâng gói, thêm monitoring hoặc tạo chi phí.

Evidence 83/83 tests và build/lint/syntax/whitespace PASS được tái sử dụng; lượt
xuất bản này không chạy lại tests, audit hoặc kết nối database cloud.

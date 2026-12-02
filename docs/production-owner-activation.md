# Novely — Owner review và kết quả activation

> **CURRENT: attempt05 PASS — Production activated, ingress closed.** Direct TLS,
> bounded Pooler authentication, full admission, actual singleton and HTTP
> health/readiness200 all verified. See [release and Render handoff](production-render-release.md).
> The failure reports below are historical evidence, not the current status.

> **Latest: attempt04 FAIL, baseline restored.** Offline generation/SCRAM native
> Local LOGIN, URL encoding, Pooler username and env parsing PASS. Explicit URI
> encoding also covers reserved-character inputs; the generated password remains
> 64-character URL-safe and was provisioned only once in this attempt.
> Direct Production connection PASS with verified TLS, exact role/project/version
> and READ ONLY/ROLLBACK. Pooler authentication attempt1 failed28P01; attempt2
> succeeded after5s backoff, without password rotation. No circuit breaker seen.
> Exact root cause from installed pg/lib/client.js159: the executor called
> `connect()` again on the client already connected by the new bounded-auth helper.
> The actual error is `Client has already been connected. You cannot reuse a client.`
> It was not a server/session termination; the earlier interpretation of the safe
> stack was incorrect. The redundant connect has been removed. No admission query
> or singleton/HTTP probe was reached in this attempt.
> Controlled recovery PASS, new runtime env removed, no additional activation or
> role churn. Owner approval/budget remain valid; no release commit/push or Render
> deployment. Receipt: protected `attempt-04/activation.json` in the directory below.
> Evidence45/45 retained; no full suites/audit/backup repeated.

> **Retest mới nhất (attempt03, 02/12/2026 15:47 UTC): FAIL, đã recovery baseline.**
> Local replay tái hiện admission deadline6s với metadata RTT231ms. Bản sửa gộp
> 21 workflow queries thành1, tổng roundtrips35→15; replay sau sửa≈3,5s. Giữ
> nguyên timeout, pool1/limit2 và toàn bộ technical assertions. Scoped tests45/45
> PASS (44 integration/verifier/diagnostic cases và một case pg-protocol mới).
>
> Fresh gates và candidate SQL audit/COMMIT PASS. Lần activation duy nhất được
> phép đã dừng tại **runtime LOGIN với SQLSTATE28P01**, trước full admission hoặc
> singleton/HTTP. Cause chain được ghi nhận trong receipt attempt03. Controlled
> recovery xác minh baseline21 bảng/8 functions/1 policy/preservation, credential
> mới đã xóa. Không activation thêm, không commit/push hoặc deploy.
>
> Supabase xác nhận Supavisor có thể tạm dùng credential cache cũ sau khi thay
> password, nhưng **chưa chứng minh đó là nguyên nhân trường hợp này**. Không
> suy đoán password sai/cache là root cause đã xác minh; hiện xác định được gate
> lỗi là authentication28P01. Không đổi TLS, role rights hoặc timeout để vượt lỗi.
> [Official authentication guidance](https://supabase.com/kb/troubleshooting/supavisor-error-password-authentication-failed-after-password-rotation).
> Các phần bên dưới giữ evidence lịch sử attempt1/2; blocker hiện tại là LOGIN.

Ngày 02/12/2026. Source base `4232261d1bab547babc5d1b311bad5e37e1d4d45`,
branch `integration/backend-be01-be06`. **Activation FAIL — baseline đã phục hồi.**
Chưa có release commit mới, chưa deploy Render, không thay Vercel/main.

## Approval contract hiện tại

Người dùng đã chỉ thị rõ chuyển sang owner review và cho phép activation nếu
technical gates đạt. Đây là authority được sử dụng, không phải independent
review của thành viên ẩn danh. Không yêu cầu thêm reviewer name hoặc xin lại
budget/rủi ro pilot. Checklist owner review một lần đã được xác nhận trong chỉ
thị hiện tại:

- Owner authority và source base4232261, bốn SQL hashes đã đối chiếu inventory.
- Tái sử dụng receipts/backup/restore, source-derived constraint comparison và
  CRLF/LF canonicalization đã có; không tự lấy live hash làm baseline.
- Render Free/0 đồng, pool1/instance, role limit2 tính overlap, pilot có giám sát;
  chấp nhận giới hạn historical/CLI provenance và capacity/memory, không tuyên bố
  capacity đầy đủ hoặc danh tính/lifecycle CLI đã được xác minh hoàn toàn.
- Giữ các technical gates, rollback/recovery và ingress đóng cho lần deploy đầu.

Manifest có `APPROVED_OWNER_REVIEW`, authority `project-owner`, reviewer null,
independentReview=false. Receipt ghi lại **nội dung cho phép thực tế từ chat**,
timestamp lúc ghi nhận và source/hash bindings; Codex chỉ ghi chép, không ký thay.
Scopes/limitations bắt buộc, SHA của authorization/receipt và candidate binding
phải đủ. Chỉ một status string không đủ enable runtime. Owner và platform trust
phải dùng cùng approval record. Legacy independent-review lane vẫn được hỗ trợ
cho tính tương thích; không dùng lane đó để khai khống approval hiện tại.

Owner acceptance không thay thế TLS, pin project/host/role/version, exact ACL/RLS,
function/schema/event fingerprints, preserved-security hoặc capability paths.
Các thuật toán technical trust/canonicalization và profiles Staging không bị nới.
Known failed activation được đánh dấu BLOCKED, runtime từ chối trước khi query.

## Kết quả thực tế

| Bước | Kết quả |
| --- | --- |
| Owner contract | PASS; 21 targeted tests, gồm provenance thiếu/sai, candidate tamper, mixed authority, technical drift và blocked activation |
| Backup/SQL evidence | PASS tái sử dụng archive/hash và bốn reviewed candidate SQL hashes; không backup/restore lại |
| Fresh READ ONLY drift gates | PASS, TLS/identity PG170012, 21 bảng, 8 functions/1 policy baseline, exact metadata/fingerprints/trust/preservation; ROLLBACK |
| Statistics/Storage | PASS điều kiện hai missing rows có chapter views0/daily rows0; avatars/covers2MiB và MIME settings khớp; không repair/upload |
| Attempt1 | Executor audit lỗi42809 trước COMMIT; ROLLBACK và baseline confirmed |
| Attempt2 candidate | PASS 45 policies tổng cộng, 156 effective column privileges, 13 DELETE, 15 functions, zero sequence rights; role limit2, exact management edge/function ACL, preserved-security khớp |
| Attempt2 COMMIT | CONFIRMED; credential được tạo ngoài Git với ACL hạn chế |
| Runtime LOGIN riêng | PASS bằng role `novely_runtime_prod`, client TLS verified, session_user/current_user đúng role, READ ONLY/ROLLBACK và full Production admission |
| Singleton/HTTP runtime | FAIL trong phase `runtime-health-readiness`, trước status assertions; không có evidence health/ready200 |
| Controlled recovery | PASS; exact inverse, role mới và security delta đã gỡ, baseline21 bảng/8 functions/1 policy và metadata/trust/preservation khớp lại |

Không có DML vào dữ liệu nghiệp vụ cũ hoặc gọi mutation API. Không reset sequence,
recalc/backfill, thay quyền platform hoặc role Foundation. Credential runtime mới
đã xóa sau recovery; `novely-backend-runtime.env` cũ giữ nguyên. Các connections
của attempt đã đóng. Không chạy lại full audit, BE01–BE06 suites hay Staging.

### Lỗi executor đã xác minh

Query dùng `relkind='S' AND has_sequence_privilege(...)` vẫn có thể bị PostgreSQL
evaluate privilege function trên relation không phải sequence, gây42809. Probe
READ ONLY/SAVEPOINT/ROLLBACK đã tái hiện chính xác và xác nhận CASE guard giải
quyết. Executor đã dùng đúng CASE guard có sẵn trong verifier. Không bỏ assertion,
không mở sequence rights và không sửa SQL access/recovery.

### Blocker runtime còn lại

Standalone LOGIN/full verifier PASS nhưng bước sử dụng singleton `getPrisma` và
HTTP probe bị exception. Receipt chưa lưu nested cause chain, nên **chưa đủ
evidence xác định lỗi là admission6s, Prisma initialization hay HTTP probe**.
Không quy hai lỗi về cùng nguyên nhân, không tăng timeout hoặc retry activation
để ép PASS. Offline loader check xác nhận Production profile/role/pool1 được giữ
khi load backend env, chưa có dấu hiệu env Local ghi đè target.

Cần thu sanitized cause chain và timing của đúng phase, xử lý root cause rồi
nghiệm thu runtime; đây là blocker kỹ thuật thực tế trước deployment. Giữ ingress
đóng và manifest activation BLOCKED. Không thực hiện activation lần nữa trong
lượt này sau recovery. Không có release commit/push vì gate runtime chưa PASS.

## Receipts và provenance

Directory ngoài Git, ACL hạn chế:
`C:/Novely_Backups/production-owner-activation-20261202T150309185Z/`.

- `owner-authorization.json`: ghi nhận actual owner instruction, không phải chữ
  ký independent reviewer; source base và artifact bindings trước execution.
- `fresh-preflight.json`, `fresh-metadata.json`: fresh READ ONLY evidence.
- `activation.json`: attempt1 và rollback, không ghi đè.
- `attempt-02/activation.json`, `candidate-metadata.json`, `reviewed-access.sql`:
  candidate audit, confirmed COMMIT, runtime LOGIN, failure và controlled recovery.

Các source changes an toàn sau recovery (BLOCKED guard/diagnostic status/docs)
là local closeout, chưa commit; không gán chúng ngược vào provenance của attempt.
Không đưa password, SCRAM verifier, key, row data hoặc data fingerprints vào Git
hay báo cáo. SQL provisioning không đưa plaintext password vào statement text.

## Render Dashboard — chuẩn bị, chưa Deploy

Người dùng đăng nhập GitHub và thao tác Dashboard, **không cần Render API key**.

| Trường | Giá trị |
| --- | --- |
| Repository / Branch | `heimingtou/Novely` / `integration/backend-be01-be06` |
| Runtime / Region | Node24 / Singapore |
| Root Directory | Để trống |
| Plan / Auto-Deploy | Free / Off |
| Health Check | `/api/v1/health/ready` |
| Ingress | `PRODUCTION_BUSINESS_INGRESS=closed` |

Build:
```sh
npm ci --prefix backend --include=dev && npm run build --prefix backend && npm prune --prefix backend --omit=dev
```

Start:
```sh
npm start --prefix backend
```

Dùng [Dashboard env/CA checklist](render-dashboard-review-checklist.md) và
[env template](../backend/.env.production.example), không import env admin hoặc
Staging. Không tự đặt PORT, pool override, TLS bypass hay migration/pre-deploy.
Runtime credential hiện không tồn tại sau recovery; không lấy role read-only hoặc
postgres thay thế. Không bấm Deploy cho đến khi blocker được xử lý, activation
và readiness PASS, có runtime env mới cùng release SHA hợp lệ. Không merge main
hay đổi Vercel để lấy source. Budget/owner authority không cần phê duyệt lại.

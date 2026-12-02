> Latest decision: Render Free, zero hosting budget. [Render preparation](render-free-production-preparation.md) supersedes the provider recommendation and pool5/no-overlap proposal below. Earlier backup/restore/metrics evidence remains historical and unchanged. No activation or resource PASS is implied.

# Novely — Final Production Preparation

Ngày02/12/2026; website https://novely-two.vercel.app. **Local preparation PASS;
Production activation chưa được phép.** Không thay dữ liệu/quyền Production,
trusted manifest, Vercel hoặc hosting. Không chạy lại acceptance suites.

## Kết quả và provenance

Source HEAD `1fb980372738e963595138d1e4c9e5734a65a202` (handover BE01–BE06).
Tái sử dụng PC02.3A119 tests/RO1219 tests và browser reports; SQL candidates/runtime
không đổi trong task này. Các collectors là ignored scripts có phạm vi task,
không phải runtime/monitoring framework mới.

Receipts/data/archive đều ở directory ACL hạn chế ADMIN/SYSTEM:
`C:/Novely_Backups/final-production-20261202T110926631Z/`.
Không đưa row data, table data digests, credential hoặc object keys vào Git.

| Hạng mục | Kết quả |
| --- | --- |
| Metrics M1 | HTTPS GET200, pin project, no redirect/retry, capped response, numeric allowlist |
| Metrics M2 | 3 additional GET, cách nhau>60s; tổng4 requests, không daemon/monitoring stack |
| Fresh backup | CUSTOM public schema21 bảng, serial một connection, libpq TLS verify-full/CA, source READ ONLY, bounded timeouts |
| Isolated Local restore | PASS21/21 COPY data manifests, 12.233 rows, sequence states10/10; không restore cloud |
| Restore catalog | 21 tables,70 indexes,14 triggers,8 functions,103 core constraints; unvalidated0/content mismatch0 |
| Function comparison | 8/8 canonical bindings PASS, hai EXACT/sáu body-CRLF→LF; raw evidence giữ nguyên |
| Targeted platform descriptors | READ ONLY15s/ROLLBACK, đủ6 event descriptors; body hashes6/6 khớp RO3 cũ, không unknown config keys |
| Attestation/activation/recovery | Candidate chuẩn bị, independent approval vẫn PENDING |

## 1. Backup và verified restore — hoàn tất

Archive `production-public.dump`: **709.139 bytes**, SHA-256
`c1857ae8b6aa5e9a59413ed893a4e3b7ca7dda26cef8637cef58e7ddbe97f613`.
Đây là file hash, không phải user-data fingerprint. Nguồn pin PG170012,
postgres.sctbtzvlzrhrhqveceln, Session Pooler Sydney5432, reviewed CA/hostname.
Guard connection READ ONLY/ROLLBACK đóng trước serial pg_dump; không mở runtime
pool5 hoặc chạy parallel dump. pg_dump dùng consistent snapshot riêng. Không gán
source guard và dump thành cùng snapshot, không đối chiếu data với live snapshot
khác rồi coi đó là integrity proof.

Phạm vi backup: **public business schema/data21 bảng**, có metadata gốc trong
archive. Không phải full-project backup của auth/storage/platform schemas hoặc
binary Storage objects. Role passwords/cluster roles không export. Phạm vi này
tiếp nối backup ứng dụng trong runbook; không thay thế disaster recovery toàn
Supabase nếu nhóm cần phạm vi đó.

Restore vào `127.0.0.1:5432/novely_final_restore_20261202t110926631z`, DB mới,
guard refuse nonempty/wrong target. Giữ mọi DB Local cũ. Original archive nguyên
bytes; Local replay --no-owner/no-privileges, giữ data intact. Compatibility:

- Bỏ CREATE SCHEMA public vì template0 đã có public; không DROP schema có sẵn.
- Chỉ bỏ Foundation genres policy tham chiếu novely_backend không tồn tại ở
  Local; không tạo/đổi cluster role. Policy nguyên gốc vẫn trong archive.
- Chỉ bỏ132 ALTER COLUMN pg_attver Supabase-only metadata khỏi SQL replay Local,
  không bỏ business constraints/triggers/cột/rows. PG18 không có storage parameter
  đó. Giữ raw và sanitized SQL ngoài Git cùng TOC omissions.

Các lần lỗi schema/pg_attver rollback. Một diagnostic sau restore so object JSON
theo thứ tự keys và alias contentMismatch/case sai đã báo BLOCKED dù dữ liệu đúng;
đã sửa verifier so theo tên bảng và alias thực tế, không nới data/counter assertions.
Receipts thất bại vẫn giữ. Final `restore-verified-final.json` PASS. COPY row bytes
được sort theo bảng để độc lập thứ tự rows; columns/count/hash khớp21/21. Sequence
value/is_called từ archive và roundtrip khớp10/10, không reset sequence source.

Sau verification đã DROP đúng task-owned Local clone, không FORCE hoặc drop DB
cũ; `local-cleanup.json` ghi kết quả. Production data không lưu trong repo/Local
app DB; archive/SQL roundtrip vẫn ở protected directory cho reviewer. Đây là
restore-integrity evidence, không phải nghiệm thu ACL/LOGIN Production runtime.

## 2. Metrics và budget

Window **11:09:26–11:19:26 UTC** (18:09–18:19 Việt Nam), bốn samples, không phải
historical24h hoặc continuous peak. M2 window có thao tác backup, không suy nhân
quả mọi memory delta là do backup. Không gọi REST/Storage/Management API, không
tạo API key/PAT. Secret chỉ trong process; không lưu/hash credential hoặc raw
full metrics response. Thiếu metric ghi unavailable, không đổi thành0.

| Chỉ số | Quan sát |
| --- | --- |
| Committed_AS | 1.288.134.656–1.303.773.184 bytes |
| CommitLimit | 1.286.836.224 bytes |
| Commitment/limit | khoảng100,10–101,32%, cả bốn samples đều vượt limit |
| MemTotal | 426.196.992 bytes |
| MemAvailable | 169.017.344–197.922.816 bytes |
| Swap used | khoảng291–301MiB trong4 samples |
| OOM counter | 0 ở cả bốn samples; không chứng minh mọi rủi ro OOM bằng0 |
| Swap counters | pswpout tăng5.011, pswpin tăng11.393; đơn vị exporter counter, không tự quy ra MB khi chưa pin page size |
| Shared Supavisor clients | Không có series được xác minh trong collection; không dùng PgBouncer thay thế |

Metric tên max_connections_connection_count trả60 không được dùng làm số client
đang mở. Giữ Dashboard current7/60, live9/60, visual peak<15 chưa exact và RO5
snapshot13 client backends database postgres như evidence riêng, không ghép thành
một peak thống nhất. Memory commitment khác RAM usage; số available còn lớn không
xóa risk committed vượt limit. [Reports memory semantics](https://supabase.com/docs/guides/observability/reports#memory-commitment).

**Đề xuất budget tối thiểu để owner review, chưa approve:** một Express instance,
một Node process, một pool max5/LOGIN5, không rolling overlap; reserve đủ5 sessions
vì current implementation prewarms/holds pool. Giữ timeouts12s/6s/5s. Server
ordinary ceiling57 (60−3−0), đề xuất thêm operating headroom10; shared-client
headroom20 trên limit200. Với các thành phần ngoài candidate được tính đủ:

```text
existing_server_budget + 5 + 10 <= 57    (existing <= 42)
existing_shared_client_budget + 5 + 20 <= 200  (existing <= 175)
```

10/20 là đề xuất vận hành, không phải default Supabase hoặc budget đã đo/duyệt.
Connection budget có vẻ khả thi với các Dashboard snapshots nhưng chưa PASS
toàn phần: chưa có exact shared-client usage và peak/bounds được review.

Resource gate đề xuất: commitment≤90% limit sau khi dự trù candidate, available
memory≥20%, không OOM delta và không swap-out kéo dài trong window đại diện. Đây
là proposed criteria, không phải tiêu chuẩn Supabase. **Hiện memory gate NOT PASS**.
Không thể cấp budget an toàn cho5 connections mới chỉ từ current counts thấp.
Không đổi DB settings, không tự giảm pool để lách profile, không nâng gói.

Đường xử lý ngắn: owner review existing workload/connection/memory commitments,
chốt headroom và cho phép follow-up READ ONLY hẹp nếu cần. Nếu muốn pool nhỏ hơn
để phù hợp Nano, cần quyết định đổi contract/admission và targeted regression riêng;
không tự implement trong task. Metrics API chưa cung cấp bằng chứng shared-client
count; cần Dashboard/export được quyền truy cập hoặc xác nhận Supabase về metric,
không tự mở rộng sang endpoint khác.

## 3. Attestation và final SQL candidate

[Attestation proposal](../database/proposals/final-production-attestation-candidate.json)
bind source HEAD, old evidence capture provenance, fresh backup hash, candidate
SQL hashes, source-derived4 CHECK forms, proposed trust identity và sáu fresh event
descriptors. Trạng thái **PENDING_INDEPENDENT_REVIEW**, reviewer null, activation false.
Old captured source SHA được tách khỏi source SHA đang đề nghị reviewer review.

Reviewer cần xác nhận CLI administrative lifecycle/operator provenance; digest
quan sát không thay xác nhận độc lập. Supabase platform roles không DROP/ALTER/
REVOKE. Preserved-security digest cũ là đề xuất có timestamp/recipe, không tự
chấp nhận làm trusted value; fresh compare trong activation window vẫn bắt buộc.
Sáu event descriptors đã đủ, hashes không drift từ RO3, không cần audit lại toàn bộ.

Final SQL giữ đúng candidates đã test, không sửa body/grants để ép PASS:

- [Activation access](../database/proposals/pc02-production-access.sql): role NOLOGIN,
 7 net-new functions,44 net-new policies,156 column actions,13 DELETE grants;
 exact management edge, target/baseline interlocks, không COMMIT.
- [Recovery](../database/proposals/pc02-production-recovery.sql): guarded exact inverse,
 không DROP OWNED/CASCADE/broad revoke; no unknown dependencies, giữ website cũ.
- [Preservation recipe](../backend/scripts/sql/production-preserved-security.sql):
 chỉ projection net-new management edge đã audit, bảo toàn các quyền khác.

Hashes đã đối chiếu candidate inventory. Placeholder baseline và hashes trong
trusted plan vẫn pending/cũ: **không chạy SQL trực tiếp trước independent review**.
Sau reviewer approval mới chuẩn bị substitution/rehash được review, không tự đổi
APPROVED status, platformTrust hoặc connectionBudget trong production-plan.json.

## 4. Hosting đề xuất — chưa tạo tài khoản/service/deploy

| Lựa chọn | Giá/đặc điểm đã xác minh | Phù hợp contract |
| --- | --- | --- |
| DigitalOcean Basic1GiB | khoảng$6/tháng, chưa gồm domain/tax/add-ons | **Khuyến nghị low-cost**: operator quản lý một Node24 process và stop→start, không rolling overlap; HTTPS/domain/secrets/firewall cần cấu hình trước deploy |
| Render Free | miễn phí; idle15 phút sleep, cold start khoảng1 phút | Có managed HTTPS, nhưng cold start vượt BFF30s; chỉ chọn khi chấp nhận hạn chế và có cách stop old trước new. Không mặc định xem là production-fit |
| Koyeb Free | 512MB,0.1vCPU; idle1h scale-to-zero; vùng Frankfurt/Washington | Chính nhà cung cấp mô tả hobby/preview, không production; không ưu tiên cho cutover chính |

Nguồn: [DigitalOcean pricing](https://www.digitalocean.com/pricing/droplets),
[Render Free](https://render.com/docs/free),
[Koyeb instances](https://www.koyeb.com/docs/reference/instances).
Đánh giá phù hợp là inference từ deployment contract. Các PaaS zero-downtime
deploy có thể mở process/pool mới trước đóng pool cũ; overlap setting0 không tự
chứng minh không có overlap khởi động. [Railway lifecycle](https://docs.railway.com/deployments/deployment-teardown).

VPS khuyến nghị không tăng Supabase compute và không giải quyết DB memory thay
owner. Có chi phí/vận hành server; cần owner chọn/approve. Giữ exact backend HTTPS
origin **chưa chọn**, không domain giả. Dùng contract build/start/health hiện có;
đóng gói cả backend và database/proposals đúng relative paths. Source config không
đổi; no autoscale/cluster, ingress private/health-only lúc verification, TLS/CA
mount và SIGTERM drain20s. Preserve Next/chatbot/env/Vercel hiện tại.

## Quyết định còn cần — một vòng review

1. Chỉ định reviewer độc lập ký attestation/baseline/SQL inventory, xác nhận CLI
 provenance. Không cần xin lại thiết kế đã duyệt hoặc lặp119 tests.
2. Chốt budget10/20 hoặc margin khác có căn cứ; xử lý memory gate chưa đạt và
 nguồn shared-client evidence. Không đề nghị approve activation trên metrics hiện tại.
3. Chọn hosting, ngân sách và exact HTTPS origin (đề xuất VPS1GiB khoảng$6/tháng),
 người vận hành và cửa sổ stop/start không overlap.
4. Sau khi ba mục trên đủ: approval execution riêng cho activation/runtime LOGIN/
 secret provisioning/BFF switch. Website cũ giữ nguyên tới lúc đó. Backup public21
 và Local restore đã hoàn tất, không còn chờ approval backup của lượt này; nếu
 cutover quá xa hoặc cần scope disaster recovery toàn project, reviewer xác định
 việc refresh/bổ sung backup trước apply.

Local artifacts có thể review/commit độc lập; chưa stage/commit/push trong task.
Không BE07–BE10, không deploy hoặc merge main. Fresh backup/metrics/descriptor
probes là phần evidence mới; không tuyên bố full Production admission hoặc HTTP
acceptance đã PASS. Báo cáo này là entry point tổng hợp; receipts là raw evidence
ngoài Git, không credentials/logs/private data trong commit.

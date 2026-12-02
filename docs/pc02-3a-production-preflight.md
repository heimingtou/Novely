# PC02.3A — Production Read-only Preflight

**Final Resolution update:** targeted READ ONLY supplement ngày 02/12/2026
10:14:15.694–10:14:23.033 UTC đã PASS, ROLLBACK và đóng client. Đã giải thích
6 CRLF/LF function mismatches và xác định đúng 4/103 CHECK cast renderings khác;
PG18 Local reparsing tái hiện được cả bốn. Hai missing statistics vẫn cùng IDs,
zero chapter/daily views. Local Production canonical/trust/membership candidate
đã kiểm thử; trusted manifest vẫn PENDING, không activation. Chi tiết và evidence
mới tại [final blocker resolution](pc02-3a-blocker-resolution.md#9-final-resolution--d09d12).

Các kết quả RO1–RO5 dưới đây giữ nguyên trạng thái tại lần audit ban đầu; không
đổi raw PARTIAL_NOT_PASS hoặc gán offline replay thành fresh live RO1 PASS.

**RO1–RO5 đã thực hiện; overall BLOCKED, không đủ điều kiện activation.**
Không sửa source/runtime/verifier/manifest/env để vượt gate. Không cấp quyền,
repair data, backup/restore, hosting, deployment, Vercel, stage/commit/push/merge.
Không chạy Staging audit hoặc các test suites đã PASS.

## Provenance, target và receipts

- Source SHA: `5bf47d3058c46d9168d6394b26c602e2df3a64bb`, branch
  `integration/backend-be01-be06`. Tracked tree clean lúc thực thi; `Microsoft/`
  untracked giữ nguyên. Source commit đã chứa reviewed PC02.2.
- Ngày 02/12/2026, execution window **07:44:43.336–07:45:43.268 UTC**
  (14:44:43–14:45:43 giờ Việt Nam). Các RO dùng snapshot độc lập, không ghép
  timestamp hoặc tuyên bố cùng một database snapshot.
- Pin `sctbtzvlzrhrhqveceln`, Session Pooler
  `aws-0-ap-southeast-2.pooler.supabase.com:5432`, database postgres,
  login `postgres.sctbtzvlzrhrhqveceln`; server current_user postgres, version
  **170012**. Project GUC NULL, không dùng GUC làm identity proof.
- CA bytes/validity khớp reviewed Supabase Root2021; rejectUnauthorized=true,
  SNI/hostname pin, encrypted/authorized TLS socket PASS. Không thay SSL Enforcement
  hoặc dùng pg_stat_ssl của hop Pooler→PostgreSQL thay proof client TLS.
- Credential ACL đã kiểm trước khi đọc. Secret chỉ đọc trong Node process, không
  đưa vào env ứng dụng, stdout, logs, receipts hoặc Git. Không hash password.
- Receipts: `C:/Novely_Backups/pc02-3a-20261202T074320183Z/`.
  Directory tắt inheritance, chỉ current Windows user + SYSTEM; đã kiểm ACL
  từng file và readback SHA-256. Không overwrite receipts lịch sử.
- Execution wrapper ignored `backend/.local/pc02-3a/preflight.mjs`, không phải
  runner/runtime source đã commit. Actual wrapper bytes và các source SQL/runner/
  runbook/plan SHA-256 được ghi trong provenance mỗi receipt.
- RO1 dùng đúng `production-audit.pg17.mjs --production-admin-only` (60s).
  RO2–RO5 tái sử dụng guarded READ ONLY transaction helper (15s), UTC và
  pg_catalog,public,pg_temp. RO2 trích ba SELECTs reviewed, guard target/version
  nằm trong wrapper mỗi transaction. Không chạy BEGIN/ROLLBACK lồng nhau.
- Mỗi successful collection chỉ trả PASS sau ROLLBACK; client được đóng trong
  finally. Node/child đã kết thúc; không giữ transaction hoặc runtime pool chờ chat.

Các hashes dưới là **receipt file hashes**, không phải per-table data digests:

| Receipt | SHA-256 |
| --- | --- |
| target-attestation.json | `fbd58da7aca0c3985105fe3e44f6c085280775be19f8df94f52459cf0374ba4a` |
| RO1-admin-only.json | `3d4c197459842e0bac9e905e9ae272953efb115ca806066f40690c63cc4df5ee` |
| RO2-statistics.json | `a89f3c85b8d92eefe4fc5169b22f618202075a8437076a7c64b4332dbf33f3cf` |
| RO3-preserved-security.json | `071d0f3fde05125582ca98351b602ecb3b5081ed0fed9c2cd89e600a6087a015` |
| RO4-schema-trust.json | `104df4ed0aa876d9ce413c948da29c9ddea8cb703c15105f71e27794ae9693a7` |
| RO5-capacity.json | `36b1e5de8ff9f52a09d6b654ddc09634d3a29c98d61795bd36e330b551e2fae3` |
| receipt-index.json | `2ada1917eef015a8a1628751c262aeb857d20c3493826e762d9101048ec91f64` |
| closeout.json | `cc64e0eb7da2d237b7d6e4d2347100ba40ed885e892b73b45969f567a4656647` |

`analysis.json` và `closeout.json` giữ aggregate analysis, diagnostic và inventory
hashes, bao gồm index gốc. Per-table digests, missing-novel IDs và timestamps chi
tiết chỉ nằm trong restricted receipts, không sao chép vào tài liệu Git.

## Kết quả từng nhóm

| Nhóm | Collection | Gate/kết luận |
| --- | --- | --- |
| RO1 | SQL/TLS/READ ONLY/ROLLBACK PASS | Runner overall **PARTIAL_NOT_PASS**, không relabel thành COMPLETE |
| RO2 | PASS | Hai missing rows có zero chapter views và zero retained daily rows; không repair |
| RO3 | PASS | Baseline metadata đã capture với grantor, chưa phải trusted/approved admission baseline |
| RO4 | PASS về thực thi query | **Trust FAIL**: có hai unsafe SET ROLE capability paths theo reviewed predicate |
| RO5 | PASS | Capacity snapshot đã thu; chưa chứng minh quota/headroom cho pool5 hoặc topology hosting |

### RO1 — baseline và completeness blocker

Fresh counts: **21 tables / 70 indexes / 14 table triggers / 8 public functions /
1 policy / 10 sequences / 6 event triggers**. Tổng **12.233 rows**. Có 103
constraints: 37 CHECK, 34 FK, 21 PK, 11 UNIQUE; invalid indexes/unvalidated=0.
Sequences đã đọc state, không gọi nextval, zero behind-max.

21/21 row counts + digests khớp receipt D08 của PC02.1. Comparison có limitation
provenance lịch sử đã được người dùng chấp nhận; đây không phải assertion về
mọi write ngoài execution windows hoặc approval activation.

Integrity giữ nguyên: missing/chapter-content mismatch/cross-chapter-parent=0;
published chapter count, last timestamp, novel/chapter likes, active comments và
user-follow counters mismatch=0. 642/642 bookshelves reading_status NULL.
`missing_statistics=2`; lifetime-vs-daily mismatch=51, không force-zero.

Storage catalog: avatars/covers public=true, đều 2.097.152 bytes,
PNG/JPEG/WebP; object counts 1/2. Không đọc object keys/content, không gọi Storage
HTTP. Catalog evidence không chứng minh anonymous HTTP write denial.

**Completeness compatibility findings**, chẩn đoán offline từ receipt, không
chạy lại suite hoặc sửa source:

- `file_size_limit` bigint trả về **string**; predicate Storage đòi safe integer
  number nên fail dù observed value là 2MiB.
- `ARRAY(pg_roles.rolname)` là PostgreSQL `name[]`, pg nhận **string** cho cả
  8 functions; predicate metadata đòi array cho effective_execute_roles nên fail.
- Session, all-table fingerprint, integrity và observational social-evidence
  predicates đạt; metadata và Storage predicates không đạt. Chuyển riêng bucket
  limits sang number trong bản sao memory chưa đủ vì còn metadata array typing.
  Không thay source, hash hoặc label của raw receipt.

Đề xuất task local riêng để review/fix audit result typing (ví dụ explicit text[]
và xử lý bigint an toàn), giữ fail-closed validation, dùng fixtures có shape như
receipt thật. Không cần tự rerun cloud hoặc thay admission verifier để xử lý lỗi
completeness này. Hiện RO1 vẫn PARTIAL_NOT_PASS.

### Đối chiếu candidate — không tự nhận live hashes

- Table/column/index/trigger hashes **4/5 khớp** candidate. Column candidate có
  genres.description phù hợp observed Production; không cấp thêm SELECT cột đó.
- **Constraints hash khác** dù tổng/count-by-type khớp 103. Chưa đủ raw canonical
  definition comparison để kết luận chỉ do formatting hoặc một thay đổi cụ thể.
- 8 functions đều owner postgres, SECURITY INVOKER. Hai content-sync hashes khớp;
  **6 hashes khác candidate**: recalc_counters, set_updated_at và bốn counter
  triggers. Chưa chứng minh chỉ khác EOL; không normalize rồi coi PASS.
- 7 functions và 44 policies mới chưa được áp dụng, role mới chưa tồn tại là
  expected baseline; không coi thiếu candidate objects là lỗi của Production.
- Candidate event inventory/preserved digest/review/budget vẫn pending/NULL;
  không copy các values vừa đọc vào trusted manifest. Cần source/definition review
  độc lập để phân loại mismatch trước một proposal update được phê duyệt riêng.

### RO2 — missing statistics và semantics

Hai novel đều published/ongoing, mỗi novel có đúng một published chapter;
**chapter views=0, retained daily rows=0 và retained daily views=0** cho cả hai.
Một novel tạo trước audit BE02.4, một novel tạo ngày 30/11, sau reported audit
minute 27/11 09:13 UTC. Điều này giải thích chronology tăng từ 1→2 ở mức tạo
record, nhưng không chứng minh nguyên nhân hay identity của missing row lịch sử
khi lịch sử chỉ có aggregate, không có receipt lineage tương ứng.

Observed state phù hợp khả năng source Writer tạo novel/chapter mà chưa có view:
statistics không bắt buộc bởi FK, chỉ upsert khi first view. Không thấy điều kiện
positive historical views bị first-view INSERT=1 ghi thiếu cho hai rows tại
snapshot này. Đây không phải approval sửa dữ liệu hoặc cho phép write enablement;
giữ hai missing rows và kiểm fresh state trước cutover.

60 statistics rows: equal daily/lifetime=9, lifetime>daily=51, daily>lifetime=0.
Retained daily series **24/10–22/11/2026**, 30 distinct days, 1.410 rows và tổng
retained daily views 128.184. Source không chứng minh retention semantics lịch
sử; không recalc hay suy rằng lifetime phải bằng daily sum.

Date-only caveat: RO2 DATE fields được node-pg serialize thành JS Date theo client
timezone nên raw ISO có thể là 17:00Z ngày trước đó. Calendar range ở trên đối
chiếu RO1 `day::text`, không phải dịch/chỉnh dữ liệu SQL. Raw receipt giữ nguyên.

### RO3/RO4 — security baseline và trust blocker

RO3 capture đầy đủ 11 metadata sections của preserved-security recipe đã review,
có grantor và deterministic ordering. Không password, không secret GUC values;
không tự trust chỉ vì capture thành công.

PUBLIC CREATE=false; creators inventory là postgres, pg_database_owner và
supabase_admin (reviewed platform/owner classes). Tuy nhiên reviewed predicate
trả hai unsafe paths:

| Untrusted theo predicate | CREATE-capable target | Capability |
| --- | --- | --- |
| cli_login_postgres | postgres | SET ROLE=true; direct/inherited/admin-option=false |
| cli_login_postgres | pg_database_owner | SET ROLE=true; direct/inherited/admin-option=false |

Tên role có thể liên quan platform CLI nhưng không đủ chứng minh đó là trusted
exception. **Gate FAIL**, không whitelist hoặc REVOKE role/membership/platform.
Dừng phần trust/activation liên quan; chỉ hoàn tất RO5 độc lập. Đề xuất platform
owner xác minh provenance/lifecycle/capabilities role và review chính sách riêng.
Không có thay đổi quyền nào trong task này.

### RO5 — capacity snapshot

max_connections=60, superuser_reserved=3, reserved_connections=0. Snapshot database
postgres: 13 client backends (1 active + 12 idle), gồm chính audit connection;
có 2 background workers được inventory riêng. Authenticator=4 connections,
postgres=2 (gồm auditor), novely_backend=0 với role limit5; runtime mới chưa tồn tại.

Không suy ra usable headroom bằng cách lấy 60 trừ các số trên: max_connections
thuộc server, snapshot hiện tại không chứng minh mọi database, Supavisor client/
server quota, workload đỉnh hoặc hosting worker/rolling topology. Pool5/LOGIN5
vẫn là proposal, chưa được đo/duyệt. Không stress, mở runtime pool hoặc đổi limit.

## Kết luận và bước xử lý đề xuất

1. Giữ **activation BLOCKED**, không tiếp tục SQL apply/LOGIN/hosting/deploy.
2. Review riêng RO1 typing/completeness bug bằng offline receipts; giữ lịch sử
   PARTIAL, không hạ gate hoặc sửa manifest trong PC02.3A.
3. Platform owner review cli_login_postgres trust paths, không tự thay quyền hoặc
   whitelist. Phân loại constraint + sáu function mismatches từ canonical/source
   evidence độc lập; cần approval bổ sung cho follow-up live queries nếu cần.
4. Chấp nhận/bảo toàn zero-view missing statistics tại snapshot sau review nghiệp
   vụ; fresh revalidation trước cutover. Không backfill/counter repair.
5. Hosting/origin chưa chọn, budget/Supavisor chưa chứng minh; backup/verified
   restore và activation chưa có approval. RO1–RO5 approval không bao gồm chúng.

Task dừng tại preflight/report. Thay đổi tracked scope chỉ báo cáo này; ignored
execution/analysis artifacts ở backend/.local/pc02-3a, raw receipts ở đường dẫn
ngoài Git trên. Không stage/commit/push/merge, không đụng Microsoft/.

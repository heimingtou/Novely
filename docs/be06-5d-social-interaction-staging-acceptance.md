# BE06.5d — Final Social Staging Activation

Ngày 30/11/2026, branch `feature/social-interaction`, source `ccc71ea`.
**PASS Staging activation, full live acceptance và cleanup. Social đã enable.**
Đây chưa phải nghiệm thu browser BE06.6 hoặc hoàn thành toàn bộ BE06.

## 1. Phạm vi và evidence

Tái sử dụng executor preflight/apply/recovery/final của BE06.5b và
`backend/staging-prep-tests/social-live.pg17.mjs`, chạy với pool repair BE06.5c.
Bản copy ignored chỉ đổi thư mục receipts, prefix fixture `be065d` và relative
imports theo vị trí file; không sửa runtime, assertion, timeout hoặc SQL permissions.
Compile offline toàn bộ extracted Social/temp-shadow/Auth-Writer assertion blocks
PASS trước cloud apply; syntax PASS. Không chạy lại Local suites/read-only Library
probe đã nghiệm thu BE06.5c vì source tương ứng không thay đổi.

Receipts riêng: `backend/.local/social-staging-final/` (ignored). Giữ nguyên evidence
`social-staging/`, `social-staging-retest/`, `pool-repair/` và các báo cáo BE06.5,
BE06.5b, BE06.5c. Không có credential, cookie, token hoặc dữ liệu người dùng trong
báo cáo này. Credential nguồn vẫn ở ba file Staging ngoài Git trong
`C:/Novely_Backups/`; không sao chép credential vào repository.

## 2. Fresh preflight — PASS

- Target duy nhất `bcttdqldlvqtmepxhxwz`, PG17 Session Pooler
  `aws-1-ap-northeast-1.pooler.supabase.com:5432`, database `postgres`.
- Runtime LOGIN `novely_auth_staging`; TLS xác minh CA và hostname đầy đủ, dùng CA
  `D:/prod-ca-2021.crt`. Admin chỉ audit/apply/bootstrap/cleanup, không làm HTTP runtime.
- Dừng đúng Express Library PID25144 sau khi kiểm command line và listener4000;
  Next3000 không có listener. Không kill toàn bộ Node hoặc mở nhiều runtime pools.
- Independent runtime Library admission PASS. Audit/capture FK, constraints,
  indexes, triggers, RLS, ACL, default ACL, function definitions và fingerprints
  count/hash21 bảng. SQL access/recovery byte hashes khớp manifest đã review.
- Schema trust dùng đúng predicate verifier đã duyệt: `PUBLIC CREATE=false`,
  `unsafe_path=false`, runtime tồn tại, `unsafePaths=[]`. Kiểm effective CREATE,
  INHERIT/SET ROLE/ADMIN OPTION paths của untrusted roles; không thêm whitelist,
  không REVOKE platform. Application-facing roles không có effective CREATE(public).
  Capabilities quản trị của postgres/pg_database_owner/supabase_admin được phân biệt
  theo reviewed trust roots, không thay đổi.

| Metadata | Fresh Library baseline | Social candidate/final |
| --- | ---: | ---: |
| Public tables | 21 | 21 |
| Policies | 44 | 44 |
| Runtime column privilege rows | 156 | 156 |
| Public functions | 12 | 16 |
| Runtime table DELETE grants | 13 | 13 |
| Effective sequence rights | 0 | 0 |

## 3. Controlled apply — PASS

Chỉ apply `database/proposals/be06-social-access.sql`, đúng4 functions đã duyệt.
Trong guarded admin transaction: kiểm lại Library admission/schema trust, owner,
SECURITY DEFINER, signatures, fixed `search_path=pg_catalog,public,pg_temp`, body,
direct/effective EXECUTE ACL và full candidate admission bằng grantee thực.
Chỉ COMMIT sau transaction audit PASS. Independent runtime LOGIN Social admission
sau COMMIT PASS; audit connections đóng trước live pool5.

Canonical PG17 `pg_get_functiondef` SHA256 khớp manifest Local:

| Function | SHA256 |
| --- | --- |
| novely_be06_comments | `123728944a0ba683683ac17d84c95cd8c1c30beb8342bbbd575cc0ef4620f91e` |
| novely_be06_like | `55d478fa55684f27b2986c865501a602a6db417c77454854c0af0edfc3875328` |
| novely_be06_reviews | `b404de4c4028e638a39e7878b338fe44f47fd524fb936fed51dc418373ea4cc2` |
| novely_be06_view | `d9b98ff6c9f856431e6063b3284119b21ff51301684c199fe73c141a59eb9865` |

Không thay schema nghiệp vụ, legacy triggers, policies, default ACL, column/table
grants, role membership hoặc quyền platform. Inverse recovery được chuẩn bị và
hash-checked trước ghi; không cần thực thi vì các activation gates đều PASS.

## 4. Full live PG17 acceptance — PASS 14/14 nhóm

HTTP dùng runtime LOGIN thật, một pool5 với full Social admission trên mọi socket;
Prisma acquisition12000ms, execution5000ms, admission6000ms giữ nguyên. Không retry
mutation, không thay assertion để PASS. Harness chạy từ đầu đủ17 Social endpoints:
8 like,4 comment,4 review và1 view APIs.

1. Independent runtime Social admission và dữ liệu baseline chưa đổi.
2. Năm transactions đồng thời, idle10500ms, replacement full admission và readiness.
3. Tám like APIs, duplicate/concurrent requests, counters và daily event semantics.
4. Comments Unicode/BigInt/replies/edit/moderation/tombstone/counters.
5. Reviews unique upsert, self-review denial, nullable content, bounds, own delete.
6. Guest views atomic, Origin và GET không tự ghi view; chapter overflow rollback.
7. Legacy deep threads/BigInt, membership/deleted-parent/admin edit denial.
8. Review/profile/Homepage top-rated/publication/direct SQL actor boundaries:
   **raw SQL no-context denial → replacement admission → unpublished review
   PUT404**; không còn lỗi500 của lần BE06.5b. DELETE review unpublished và view404
   cũng đạt assertion hiện có.
9. BE05 own-only SQL isolation, CAS/version microsecond, aggregate nhiều readers,
   chapter FK SET NULL, novel cascade và concurrent Writer/Social deletion.
10. Bốn concurrent guest views **đều200**, chapter/aggregate view count đúng4;
    daily overflow trả409 và rollback toàn bộ; like overflow không để lại edge
    hoặc tăng counter. Counter consistency kiểm đúng tập synthetic actors.
11. Direct counter/identity read denial và rollback transaction không tăng counter.
12. Temporary tables/functions/operators không redirect workflow hoặc legacy
    trigger sang object của caller.
13. BE03 avatar upload/follow/unfollow và BE04 Writer cover/novel/chapter CRUD trên
    union role; thực thi Storage synthetic thật trên Staging.
14. Register/login/me/logout thật trên Social runtime.

Pool diagnostics: **7 admission events**, gồm5 cold và2 replacement. Admission
**3260–4138ms**; replacement tại publication boundary **3530ms**; transaction
callback acquisition tối đa **217ms** (không bao thời gian initialize trước Prisma).
`poolFailures=[]`; không có Prisma/SQLSTATE failure ngoài các denial/rollback đã
được assertion xử lý. Readiness false khi socket thiếu, true sau full admission.

Unknown-commit/fault simulations và negative platform privilege tampering vẫn là
**Local evidence** đã nghiệm thu trước, không gọi là live cloud fault injection.
Không tamper quyền platform, không cố tạo unknown COMMIT trên cloud hoặc compensate
counter khi chưa rõ outcome. Live rollback/concurrency/denial tests ở trên PASS.

## 5. Cleanup, cutover và runtime — PASS

Prefix fixture riêng `be065d8d4e1f3bef3c`. Cleanup theo marker/ownership/IDs trong
receipt: **10 users synthetic và descendants,2 Storage objects** (avatar/cover).
Kiểm object URLs không còn truy cập được sau cleanup. Fingerprints count/hash
**21/21 bảng MATCH** fresh baseline, cả trước cutover và audit cuối sau restart.
Giữ manual data, genres5/6; không reset sequences/recalc counters toàn bảng.
Sequence values có thể tiến do fixtures; không phục hồi bằng reset sequence.

Final audit xác nhận metadata bảng/cột/FK/index/trigger/policy/table/column ACL,
default ACL và12 original function definitions/ACL không thay đổi; chỉ thêm4
reviewed Social functions. Candidate/final đúng21/44/156/16/13/0.

Chỉ sau full live/cleanup/final audit PASS mới đổi đúng một biến trong
`C:/Novely_Backups/novely-staging-runtime.env`:
`DATABASE_PROFILE=supabase-social-staging`. Kiểm parsed env đảm bảo mọi giá trị
khác, credential và AUTH_SECRET giữ nguyên. Next env không đổi.

Harness và audit LOGIN connections đóng trước restart. Express runtime chính
**PID16156** chạy tại <http://localhost:4000>, full Social admission; audit cuối
thấy đúng **5 runtime connections**. Next3000 tiếp tục dừng.

- Cold readiness503/503 rồi200 trong admission; health200.
- Năm concurrent catalog reads đều200.
- Social public likes/reviews/comments với target không tồn tại trả404 NOT_FOUND
  và no-store; guest mutation401, Origin sai403; không ghi event trong smoke.
- Final read-only metadata audit Social PASS, fingerprints21/21 MATCH.

Tooling observations: lần gọi health đầu chạy ngay sau Start-Process gặp
ECONNREFUSED trước khi listener xuất hiện; sau xác minh log Listening mới thực hiện
health/readiness gate ở trên. Bản copy final-status read-only ban đầu thiếu import
parseEnv, lỗi trước khi kết nối; đã bổ sung import cho utility ignored rồi audit
PASS. Không sửa runtime, thay timeout, replay mutation hoặc activation lại.

## 6. Files, receipts và giới hạn

Tracked deliverable mới duy nhất của lượt: tài liệu này. Không sửa source runtime,
live harness tracked, SQL/access/recovery/manifest/verifier hoặc Frontend.
`Microsoft/` untracked có sẵn được giữ ngoài phạm vi; chưa commit/push/merge.

Receipts ignored mới: `preflight.json`, `catalog-before.json`, `apply.json`,
`live.json`, `final.json`, `final-health.json`, `final-state.json`, stopped-server/PID
receipts và Express logs, cùng các bản copy executor/harness dùng trong lượt này.
Không ghi đè receipts cũ. Báo cáo thất bại BE06.5/BE06.5b giữ nguyên làm evidence.

Không kết nối Production, thay Vercel hoặc triển khai BE06.6/BE07/BE08. Chưa có
browser integration Social; đó là checkpoint riêng. Social Staging activation đã
đạt, không tuyên bố toàn bộ BE06 hoàn thành.

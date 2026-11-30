# BE06.5 — Proposal activation Social & Interaction Staging

**Chưa apply. Cần review và phê duyệt riêng trước thay đổi cloud.**
Target duy nhất novely-staging `bcttdqldlvqtmepxhxwz`, PG17 Session Pooler verify-full,
runtime `novely_auth_staging`. Production, Next.js, Storage/Vercel ngoài phạm vi.

## Artifacts để review

- [Access SQL](../database/proposals/be06-social-access.sql).
- [Inverse recovery](../database/proposals/be06-social-recovery.sql).
- [Exact candidate](../backend/src/database/staging-social-plan.json): union
  baseline Library +4 functions, hash SQL/pg_get_functiondef, signatures/arguments.
- [Admission Social](../backend/src/database/verify-social-staging.js) và
  [function ACL guard](../backend/src/database/verify-social-privileges.js).
- [Local acceptance](be06-2-to-4-social-interaction-acceptance.md).

Delta **không thêm column grant, policy, table, trigger hoặc sequence rights**.
Chỉ tạo novely_be06_like/comments/reviews/view với owner postgres theo baseline,
SECURITY DEFINER, EXECUTE chỉ owner/runtime, không grant option cho runtime. Loại
PUBLIC và mọi named default EXECUTE chỉ trên4 objects mới. Không thay default ACL
toàn cục, membership hoặc quyền role khác trên objects cũ.

Review riêng `search_path=pg_catalog,public,pg_temp`: legacy INVOKER counter triggers
resolve bảng unqualified, không chạy đúng dưới pg_catalog-only. Runtime không
CREATE trong trusted public, pg_temp cuối; body mới qualified, operation allowlist.
Không đổi trigger/search_path của mode cũ. Nếu không duyệt path này, dừng enablement
để thống nhất phương án khác, không tự sửa trigger hoặc mở direct counter UPDATE.

## Preflight và apply có kiểm soát

**Gate public-schema trust bổ sung sau Security Final Check (Local85/85 PASS):**
chạy verifier cập nhật dưới restricted LOGIN trước enablement. Audit PUBLIC ACL,
runtime, anon/authenticated/service_role/authenticator và tất cả role thường về
effective CREATE(public), cả inheritance, SET ROLE tới role có CREATE và ADMIN
OPTION liên quan. Không miễn kiểm vì NOLOGIN/NOINHERIT hoặc vì role là member owner.
Chỉ reviewed owners, superusers/platform administration (`supabase_admin`, virtual
`pg_database_owner`) là trust roots; app-facing names/runtime luôn untrusted.
Nếu untrusted có capability path, **dừng activation, capture metadata role/path,
trình phương án riêng**; không tự REVOKE quyền platform hay bỏ qua failure.

Audit name resolution phải bao gồm nested legacy INVOKER triggers. Local đã kiểm
caller pg_temp-first cùng bảng temp/function/operator trùng tên: workflows vẫn
ghi public, không chạm temp. Giữ thứ tự cố định `pg_catalog,public,pg_temp` và
function hashes đã review; public tin cậy là điều kiện bắt buộc. Không coi test
Local là bằng chứng quyền platform PG17 đã PASS. Xem
[final check](be06-2-to-4-social-interaction-acceptance.md) để biết test và nguồn PG17.

1. Dùng credential Staging ngoài Git hiện có **khi được duyệt**; không yêu cầu
   lại nếu còn dùng được. Pin host/ref/role/TLS/PG17, không dùng API key làm DB password.
2. Admission Library baseline thật PASS:21 tables,44 policies,156 column rights,
   12 public functions,13 DELETE grants,0 sequence rights; catalog/FK/RLS/ACL/default
   ACL/event trigger/fingerprints exact. Capture baseline row counts/hashes21 bảng,
   full ACL/policy/function receipts ngoài Git. Dừng nếu drift.
3. Dừng đúng Next/Express Staging đang dùng runtime, không kill toàn Node. Giữ
   AUTH_SECRET/credential, không đưa admin vào app. Chuẩn bị inverse và receipt trước ghi.
4. BEGIN trên kết nối admin đã xác minh; thay **quoted identifiers** placeholder
   role/owner bằng giá trị đã audit, kiểm byte-exact SQL hashes, apply access SQL.
   Candidate phải21/44/156/**16**/13/0; table/column policies baseline không đổi.
   Audit function owner, path, signatures, qualified body, SQL semantics, direct/
   effective EXECUTE với PUBLIC/default/member roles; không chấp nhận body khác.
5. So pg_get_functiondef PG17 với canonical Local PG18 trong manifest. Khác hash
   thì ROLLBACK và báo khác biệt; không đổi hash/relax verifier để PASS. Audit
   transaction candidate xong mới commit; có receipt commit rõ ràng.
6. LOGIN runtime độc lập sau commit, admission `supabase-social-staging` PASS rồi
   live synthetic HTTP/SQL acceptance đúng các gate Local + health/ready. Không
   dùng admin làm HTTP runtime, không bỏ negative guards hoặc own-only BE05.
7. Chỉ sau mọi gate PASS mới đổi runtime env mode Social, giữ credential/secret,
   khởi động Express và kiểm health/ready200. Frontend integration riêng sau đó;
   không tự sửa reactions/UI hoặc ghi event từ SSR.

## Recovery

Trước commit: ROLLBACK transaction, audit baseline, không enable Social.
Sau commit nếu một gate FAIL: dừng traffic, xác minh receipts và exact net-new
functions, chạy inverse trong transaction. Inverse chỉ DROP4 signatures không
CASCADE; nếu có dependency lạ phải dừng, không DROP OWNED/revoke rộng.

Dữ liệu synthetic dọn bằng ID+marker+ownership đã capture, giữ dữ liệu manual;
không reset sequences. Inverse security không tự undo interactions đã commit,
không recalc legacy hoặc trừ counter bù khi outcome unknown. Sau cleanup, đối
chiếu row hashes và exact Library security baseline trước restart mode Library.
Nếu recovery chưa khớp, giữ app dừng và báo blocker.

Local đã chứng minh inverse trả đúng snapshot policies/column ACL/functions;
PG17 full acceptance vẫn pending. Không đánh dấu toàn BE06 hoàn thành trước
browser integration sau này.

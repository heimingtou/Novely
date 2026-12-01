# BE05.5 — Đề xuất Staging activation Library & Reading

Ngày 30/11/2026. **CHƯA APPLY, cần review/phê duyệt riêng.** BE05.2–4 đã PASS
Local PostgreSQL18.3, không phải live PG17 Staging acceptance. Không cần thêm
project, technology hoặc credential ở giai đoạn proposal; không đọc env cloud.

## 1. Target và artifacts

Chỉ novely-staging `bcttdqldlvqtmepxhxwz`, Session Pooler
`aws-1-ap-northeast-1.pooler.supabase.com:5432`, database postgres, runtime
`novely_auth_staging`; TLS hostname/certificate verification và CA đã duyệt.
Production `sctbtzvlzrhrhqveceln` bị deny, không có Production grants proposal.

- [Apply delta](../database/proposals/be05-library-access.sql).
- [Exact inverse](../database/proposals/be05-library-recovery.sql).
- [Union manifest](../backend/src/database/staging-library-plan.json).
- [Full policies](../backend/src/database/staging-library-policies.json).
- [Verifier riêng](../backend/src/database/verify-library-staging.js).
- [Local acceptance](be05-2-to-4-library-reading-acceptance.md).

SQL dùng hai audited identifiers `__NOVELY_BE05_ROLE__` và
`__NOVELY_BE05_OWNER__`; Staging dự kiến lần lượt quoted novely_auth_staging và
postgres. Không nội suy identifier/password tùy ý. Executor sở hữu BEGIN và
COMMIT/ROLLBACK, không có lệnh cloud apply tự động trong proposal này.

## 2. Delta được đề xuất review

| Hạng mục | BE04 baseline | Candidate |
| --- | --- | --- |
| Column privilege rows |134|156 (+22)|
| Policies toàn public |41|44 (bỏ5, thêm8)|
| Policies hai bảng private |5 read/descendant/null-update|8 own-only CRUD|
| DELETE table grants |13|13, không thêm rộng|
| Sequence rights |0|0|
| Public functions |10|12, thêm2 narrow aggregates|
| Tables/FK/indexes/triggers/DDL nghiệp vụ |21 bảng chuyển tiếp|Giữ nguyên|

Bookshelves thêm SELECT(user_id,saved_at,reading_status,updated_at),
INSERT(user_id,novel_id,reading_status), UPDATE(reading_status,updated_at).
Reading_progress thêm SELECT(user_id,progress_percent,scroll_position,last_read_at),
INSERT(user_id,novel_id,chapter_id,progress_percent,scroll_position,last_read_at),
UPDATE(progress_percent,scroll_position,last_read_at). Giữ SELECT novel_id/chapter_id
và UPDATE chapter_id đã có; own RLS giới hạn row. Không UPDATE user_id/novel_id,
không role/hash/counters/DDL, không grant với grant option.

Bỏ be04_read và be04_descendant_delete trên cả hai bảng, bỏ be04_progress_null.
Không giữ permissive policy cũ song song. Personal SELECT/UPDATE/DELETE chỉ
user_id=context actor; INSERT/UPDATE check novel public/chapter đúng novel và
published. Khóa context do backend set transaction-local, không nhận actor client.

Narrow functions count public bookshelf và owner/admin reader count được tạo mới
với owner postgres, SECURITY DEFINER, fixed search_path pg_catalog, qualified SQL,
một tham số novel integer. Không trả user/position. Sau CREATE/OWNER, revoke mọi
EXECUTE grant từ PUBLIC/named defaults trên đúng object mới, rồi chỉ grant runtime.
Verifier kiểm owner/args/config/body hash/direct và effective ACL, gồm rôles API.
Không sửa DEFAULT PRIVILEGES toàn cục; không BYPASSRLS cho runtime.

Candidate fingerprints mới sinh từ canonical pg_get_functiondef/pg_policies trên
Local18.3. Trên PG17 phải đối chiếu canonical representation trước enablement;
nếu khác, dừng để review nội dung và manifest, **không tự sửa hash cho PASS**.
Function BE04 promotion và toàn bộ trigger functions cũ vẫn fingerprint baseline.

## 3. Quy trình apply cần duyệt, chưa thực thi

1. Xác minh đúng Staging/TLS/admin và role hiện có. Dừng đúng Express/Next Staging
   đang dùng runtime khi thực sự chuẩn bị cutover, không kill toàn bộ Node. Không
   thay Vercel. Giữ AUTH_SECRET và credential runtime ngoài Git, không đưa admin
   vào ứng dụng.
2. Audit chỉ đọc bằng baseline BE04 verifier + metadata: PG17/21 tables/RLS flags,
   FK SET NULL(column)/CASCADE, constraints/indexes/triggers, ACL/default ACL,
   PUBLIC/membership, functions/event trigger, exact41 policies/134 column rows,
   zero sequence rights. Hash cả apply/inverse/baseline SQL phải khớp manifest.
   Baseline drift => dừng trước ghi. Không áp dụng delta nếu đã có BE05 partial
   objects hoặc policies lạ; không IF EXISTS để che trạng thái nửa chừng.
3. Lưu baseline receipts và exact inverse; verify lại quyền admin đủ trước khi
   bắt đầu. BEGIN; SET LOCAL search_path=pg_catalog,public,pg_temp; áp dụng delta.
   Kiểm catalog nghiệp vụ không đổi,156 column rows/44 policies/13 DELETE rights,
   body/owner/search_path/ACL/effective rights functions. Fail => ROLLBACK ngay.
4. COMMIT security delta chỉ khi audit nội transaction PASS. LOGIN runtime độc
   lập để nghiệm thu quyền mới chỉ phản ánh đúng sau commit. Không dùng postgres
   làm runtime HTTP. Trong lúc này ứng dụng vẫn dừng/chưa enable profile mới.
5. Với approved env tạm của tiến trình test: profile supabase-library-staging;
   admission phải PASS từng physical connection, health/ready200. Không sửa
   verifier cũ để cho expanded role chạy dưới mode Novel/Auth cũ.
6. Live PG17 nghiệm thu synthetic:10 APIs, NULL/default, version `.123456`,
   concurrent create/update stale409, direct own-only SQL/no actor/pool isolation,
   counts nhiều readers/DB author-admin check, Writer FK-null/cascade/race với
   progress, rollback và outcome unknown, BE03 regression. Không thêm test data
   của người dùng vào cleanup scope; ghi rõ IDs/keys test và dọn đúng chúng.
7. Chỉ khi tất cả PASS mới cập nhật runtime env sang Library mode, giữ secret;
   Next chưa tích hợp Library ở checkpoint này, không tự sửa Frontend hay bật
   Vercel. Bàn giao report activation riêng. Không chạy Production tests.

Nếu không có audit password Staging ở lúc activation, chỉ yêu cầu biến/đường dẫn
file ngoài Git cần thiết; không gửi credential qua chat. Proposal này không cần
và không đã sử dụng credential cloud.

## 4. Controlled recovery

Trước COMMIT: ROLLBACK là đủ, không đổi env. Sau COMMIT mà bất kỳ runtime test
hoặc admission fail: dừng test/enablement, đóng đúng runtime pool, dọn fixture
được ghi nhận bằng audited admin nếu cần. Không chạy ứng dụng dưới BE04 mode
trong lúc DB vẫn là BE05, vì old admission sẽ từ chối đúng thiết kế.

Trong transaction recovery: xác minh candidate baseline không drift, apply
`be05-library-recovery.sql`. Inverse chỉ drop8 own policies, revoke đúng22
column privilege rows mới, restore5 policies BE04 với nguyên qual/with_check,
drop đúng2 functions BE05. Không DROP OWNED, không REVOKE ALL trên bảng/role,
không xóa personal rows hoặc reset sequence. Test Local đã so sánh exact column
ACL/private policies trước-sau và rows unchanged.

Audit baseline BE04 metadata/41 policies/134 column rows/10 functions/13 DELETE
rights và dữ liệu preserved trước COMMIT recovery. Runtime LOGIN mới dưới
supabase-novel-staging phải qua verifier BE04/health/ready; lúc đó mới phục hồi
env mode cũ, không đổi AUTH_SECRET. Nếu recovery audit fail, giữ app dừng và báo
lỗi cụ thể; không mở quyền rộng, không tiếp tục enablement cho PASS giả.

## 5. Phạm vi tương thích và giới hạn

- BE04 repositories chỉ đổi aggregate path khi Library privacy bật. Shared
  advisory lock `(505,novelId)` phối hợp Reader/Writer; actor/progress vẫn row lock.
  FK actions thay explicit cross-user progress UPDATE và conditional private DELETE.
- Các mode Auth/Novel/Production giữ verifier cũ. Không nới list columns/policies
  hoặc fingerprints của mode cũ; test config pin và negative admission đã PASS.
- Local developer dùng local-transition + LOCAL_LIBRARY_PRIVACY=approved-local
  sau khi áp dụng/kiểm chứng candidate trên clone phù hợp. Không dùng flag Local
  để bỏ guard Supabase; flag không bật Library trong supabase/supabase-novel-staging.
- Không schema cho bookmark/highlight/clippings/settings, không import demo,
  progress là của chương và clear history không có cross-device tombstone.
- Không Frontend/browser activation hoặc BE06. Lint Library giữ ngoài phạm vi.
  Gate cloud và quyền thực thi proposal vẫn pending cho lượt được phê duyệt riêng.

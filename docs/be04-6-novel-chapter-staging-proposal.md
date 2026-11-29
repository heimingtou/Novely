# BE04.6 — Proposal kích hoạt Novel/Chapter Staging

Ngày 29/11/2026. **Chỉ proposal, chưa áp dụng cloud.** BE04.2–5 PASS Local không
đồng nghĩa Staging hoặc browser đã nghiệm thu. Không có credential trong các file này.

## Artifact để review

1. [Read delta](../database/proposals/be04-6-novel-read-access.sql): column SELECT,
   tám read policies mới; giữ novels/reviews SELECT policies của BE03.
2. [Write delta](../database/proposals/be04-6-novel-write-access.sql): grants cột,
   policy own/admin, descendant DELETE/NULL và function promotion hẹp.
3. [Admission candidate](../database/proposals/be04-6-admission-delta.json): 30 policy
   bổ sung, expected union134 column-privilege rows ở Local, function fingerprint,
   SQL SHA256 và các gate bắt buộc. Mỗi table-level DELETE cần kiểm riêng vì không
   thể hiện qua column_privileges. Đây là candidate từ Local18.3, không phải receipt
   audit PG17 cloud hay manifest đã nạp vào verifier.
4. [Covers config](../database/proposals/be04-6-covers-plan.json): public-read bucket
   covers, cap768000 bytes, ba MIME, anonymous write=false, old deletion=false.

SQL là fragment để executor đã kiểm target bọc trong transaction; **không có COMMIT
hoặc runner cloud mới**. Placeholder role chỉ thay bằng identifier đã audit/quote,
không input HTTP. Hash SQL dùng UTF8/LF; executor tương lai phải normalize LF trước
hash và gửi SQL. Test đã apply chính các fragment trên database disposable Local.

## Quyền và promotion

Giữ LOGIN `novely_auth_staging`, không dùng postgres làm runtime. Giữ baseline BE03
11 policies và quyền Auth/User đã nghiệm thu. Delta đọc metadata/public author,
genre, canonical chapter, legacy count_like, ratings/bookshelf aggregates/statistics;
không thêm đọc PII của reader cho Writer. Runtime chung được đọc draft để phục vụ
owner/admin; API public vẫn bắt buộc published-only, không coi shared SQL role tự
phân biệt guest HTTP.

Ghi novel metadata, genre links, chapter metadata/content và derived aggregates;
xóa child **chỉ dưới novel actor sở hữu hoặc DB admin**. Child rows có thể thuộc
reader khác; không grant UPDATE text/rating của họ. reading_progress chỉ được SET
chapter_id=NULL khi xóa chương; xóa cả row chỉ khi xóa novel. Invoker content/counter
triggers cần cột content/count_like/count_comment; RLS chặn direct like/comment counter
mutation ngoài trigger, không thêm trigger hoặc gọi recalc_counters(). Derived
count_chapter/last_chapter_at/published là quyền ghi có chủ đích của service Writer,
không tuyên bố DB tự tính chúng bằng trigger.

Function mới `public.novely_be04_create_novel(text,text,text,text,text)` là SECURITY
DEFINER hẹp, vừa INSERT novel vừa promotion:

- Không nhận actor/role/password; actor lấy transaction-local context đã verify DB.
- Không nhận novel ID cũ: function tự INSERT novel với author_id=actor và defaults
  published/counters. Lock chính user, chỉ UPDATE role reader→author. Không dựa vào
  xmin vì UPDATE row cũ cũng tạo xmin thuộc transaction hiện tại.
- Runtime không có direct INSERT novels hoặc UPDATE(users.role). Service gọi function
  rồi ghi genres, trong cùng Prisma transaction; lỗi rollback cả metadata/genres/
  promotion. Admin/author không bị đổi role.
- search_path=pg_catalog, schema-qualified tables, không dynamic SQL trong function;
  runtime không có UPDATE(users.role), không sở hữu function.
- Revoke EXECUTE của mọi non-owner grantee trên **function mới**, gồm grant thừa từ
  DEFAULT ACL; sau đó chỉ grant runtime. Không đổi default privileges toàn cục.
- Phải review owner/fingerprint/ACL mới như ngoại lệ riêng, không tắt definer guard.
  Local test đã giả lập named default grant và xác minh function không giữ grant đó.

Không thêm sequence grant để đoán: Local18.3 IDENTITY đã PASS không cần sequence
privilege. Phải xác nhận lại bằng runtime PG17, chỉ đề xuất delta mới nếu thực sự
cần và xin duyệt, không tự GRANT ALL sequences.

## Admission và cấu hình

Đề xuất mode riêng **supabase-novel-staging**, ref bcttdqldlvqtmepxhxwz, cùng host
aws-1-ap-northeast-1.pooler.supabase.com:5432/database postgres/runtime role hiện có.
Mode này **chưa được implement**; cấu hình backend hiện tại sẽ từ chối nó. BE04.6
cần triển khai verifier riêng trên base BE03 + delta sau review, không sửa/nới
Production Foundation verify-supabase hoặc cho mode Auth cũ bỏ qua grant thừa.

Verifier phải kiểm union chính xác column/table/sequence/function grants,41 policies
(11 baseline +30 mới), RLS flags, role flags/membership/ownership, baseline21 bảng,
legacy9 function/event fingerprints và duy nhất promotion definer mới đúng receipt.
Giữ PUBLIC TEMP đã review, pg_temp-last, timezoneUTC, CA/hostname verify-full; không
dùng pg_stat_ssl chặng Pooler→Postgres thay chứng minh TLS client→Pooler.

Vì role được mở rộng, verifier Auth cũ sẽ fail closed sau apply. Cần drain các
process Staging dùng role đó trong cửa sổ đã duyệt; chuẩn bị code/env mode mới trước
apply, chỉ enable sau runtime LOGIN nghiệm thu. Không sửa Production/Vercel.
Env runtime ngoài Git, không mật khẩu admin; covers dùng ba biến riêng trong
backend/.env.example, không tự đọc env Next/Production. AUTH_SECRET giữ cùng Next
Staging đã duyệt để giữ session, không tạo lại hoặc đưa vào manifest.

## Apply/audit/rollback dự kiến

1. Đọc lại target/TLS/PGmajor17, role/session, catalog21 bảng, FK/index/trigger/function,
   ACL/PUBLIC/membership/default ACL và11 policies baseline từ receipt BE03. Bucket
   covers absent hoặc cấu hình đã review. Dừng mọi mismatch, không tự cập nhật baseline.
2. So sánh source SQL/hash và review PG17 deparse/fingerprint của candidate mới;
   Local18.3 fingerprint chưa thay thế chứng minh PG17. Chưa có receipt baseline cloud
   mới trong lượt BE04.2–5, nên không có lệnh apply tự động kèm proposal này.
3. Trong transaction stop-on-error với timeout/lock timeout đã duyệt: apply read/write
   fragment, kiểm effective grants/policy expressions/function ACL và role không có
   UPDATE(role). Không chạy DDL nghiệp vụ, trigger replacement hoặc migration lại.
4. COMMIT chỉ sau gate. Acknowledgement không rõ: dùng kết nối audit độc lập đối soát
   fingerprint/ACL, không tự apply lần hai hoặc khẳng định rollback.
5. Dùng LOGIN runtime độc lập qua TLS/PG17, kiểm health/ready và17 endpoint với synthetic
   fixtures: own/admin/guest, allowed/denied SQL, RLS/locks/invoker triggers/promotion,
   rollback/concurrency/unknown commit. Chỉ sau approval mới provision covers và thử
   upload/cleanup synthetic. Không dùng credential admin làm runtime HTTP.
6. Nghiệm thu fail: giữ enablement=false, dừng test traffic. Rollback security trong
   transaction: drop **đúng30 policies mới**, drop đúng create/promotion function mới, revoke
   **chỉ net-new column/table/function grants** so với baseline đã lưu, giữ11 policies
   và quyền BE03. Không DROP OWNED, không revoke toàn bảng users/profiles/follows.
   So sánh baseline ACL/RLS/functions/indexes sau restore, khởi động lại mode Auth
   cũ chỉ khi exact gate đạt. Không thay schema/data để ép rollback quyền thành công.
7. Đối soát commit không rõ trước fixture/object cleanup. Dọn đúng IDs/UUID do test
   tạo; không reset identity, không xóa dữ liệu/ảnh cũ. Bucket chỉ remove nếu do lượt
   apply tạo và rỗng. Lưu receipt ignored, không log credential hoặc dữ liệu thật.

Quy trình rollback trên là kế hoạch; Local đã test rollback business transaction
và drop disposable database/role, **chưa diễn tập security rollback cloud PG17**.
BE04.6 phải chuẩn bị inverse ACL cụ thể từ baseline tươi để review trước apply,
không chạy REVOKE rộng dựa trên mô tả này.

## Adapter cần duyệt cho BE04.7

Chỉ lớp server-side: `src/server/services/novels.js`, `chapters.js`, `genres.js`,
`catalog.js`, `writer.js`, `src/app/Writer/actions.js`; transport helper
`src/server/backend-auth-user.js` có thể dùng chung sau khi duyệt phạm vi.
Giữ export signatures/DTO, redirect/notFound, message, revalidation, cookie và
no-store; không retry mutations. Wrappers src/app/api/novels/** và genres có thể
giữ nguyên nếu service tương thích. Chưa cần sửa component/layout/CSS/routing/
Frontend dependency. Kiểm reader chapter invalidation khi tích hợp, không tự sửa
trong chặng Local. Chưa triển khai BE04.7, chưa resume Vercel.

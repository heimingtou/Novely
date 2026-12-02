# BE03.4 — Profile Update, Avatar & Follow: nghiệm thu kỹ thuật Local

Ngày 29/11/2026. Branch `feature/auth-user`, bắt đầu tại BE03.3 `07a58c6`.
Tracked tree ban đầu sạch, chỉ cache Microsoft untracked có sẵn. Không chuyển
branch/pull/merge/rebase, commit/push hoặc tạo PR.

## Kết quả và phạm vi

**BE03.4 Local PASS 17/17, FAIL 0** (một bài tổng, 16 trường hợp con).
**Regression User/Profile Read PASS 13/13, FAIL 0.** Có smoke regression Auth trong
bộ write vì sửa wiring parser/router và export helper unique; không chạy toàn bộ
Auth/Foundation hoặc bộ không liên quan. Cú pháp/diff/protected-file kiểm tra riêng.

Đã triển khai:

- `PUT /api/v1/users/me/profile` → 200 `{data:{ok:true,message:"Cập nhật hồ sơ thành công!"}}`.
- `POST /api/v1/users/:id/follow-toggle` → 200 `{data:{ok:true,following:boolean}}`.

Đối chiếu [hợp đồng BE03.1](be03-1-auth-user-contract.md),
[actions Next](../src/app/users/actions.js), [profile model](../src/lib/profile-model.mjs),
[Storage Next](../src/server/storage.js). Các file Next giữ nguyên. Backend có bản
helper profile thuần JS độc lập; test so normalization/birthday với model Next hiện tại.
Không thêm dependency, schema hoặc công nghệ.

## Hành vi và an toàn

Actor chỉ từ cookie parser, JWT verify và `AuthService.me()` đọc lại DB BE03.2.
Mỗi write yêu cầu Origin allowlist, session hợp lệ và no-store; không có PUT profile
theo ID người khác. Chỉ whitelist username/email/bio/birthday/gender/phone/facebook
và File avatar được dùng; body actor/role/passwordHash/counters/avatar URL không cấp quyền.

Validation/normalization/firstIssue/message tiếng Việt giữ theo Next. Field FormData
thiếu → chuỗi rỗng; JSON theo cùng quy tắc. Email lowercase, username trim giữ case,
Facebook HTTPS, birthday hợp lệ, phone/gender/bio đúng source. Rỗng → null trong DB.
Trùng email/username trả 409 với message của profile action, không parse SQL message.
Helper unique BE03.2 chỉ được export thêm, không thay logic Auth.

User update và profile upsert nằm trong cùng Prisma transaction, projection hẹp.
Khóa user trước khi đọc avatar; upload ngoài transaction để giữ lock ngắn. Profile
thiếu được upsert. Không chọn hash trong luồng write/session (hash synthetic chỉ được
đọc trong test để xác nhận không bị thay đổi).

Multipart dùng native Node 24 `Request.formData()`, chỉ parse sau khi buffer body
được giới hạn 3 MiB, gồm multipart overhead và cả stream không Content-Length.
Body vượt ngưỡng được xả phần còn lại không buffer trước 413 để tránh reset socket.
Avatar tối đa 2 MiB, sniff PNG/JPEG/WebP giống source; MIME/filename không quyết định type.
Chỉ nhận File, key `actorId/uuid.ext`, bucket avatars; zero-byte File không thay avatar.
Parser này chỉ áp dụng PUT profile; JSON parser 100 KB của endpoint khác giữ nguyên.

### Avatar và trạng thái commit

- Adapter giả lập thực thi upload không overwrite và removeOwned kiểm tra project
  origin/bucket/actor UUID. API không nhận key/URL từ client, không tái sử dụng key.
- Sau upload, transaction đọc avatar hiện tại dưới user lock. PUT không có avatar
  giữ ảnh mới nhất, không ghi đè ảnh do request đồng thời vừa thay.
- Callback transaction thất bại: chưa gửi COMMIT, dọn ảnh mới nếu có; ảnh cũ giữ nguyên.
- Callback hoàn tất nhưng transaction reject: coi commit chưa xác định, giữ cả ảnh
  mới/cũ, trả 503 COMMIT_OUTCOME_UNKNOWN, không retry. Test cả actual commit thành công
  nhưng mất acknowledgement và actual rollback nhưng cùng tín hiệu lỗi ở ngoài callback.
- Transaction resolve thành công: mới được dọn ảnh cũ. Cleanup lỗi không đổi response
  thành thất bại vì DB đã commit; log cố định, không in URL/credential/error thô.
- Concurrent writers trong module cùng khóa user và chỉ tạo UUID mới, không phục hồi
  URL cũ tùy ý; test xác nhận không có lần cleanup nào nhắm ảnh đang được DB tham chiếu.

### Follow

Target phải là ID integer PostgreSQL nguyên dương, khác actor và tồn tại; actor bị xóa
giữa xác thực và write bị chặn lại dưới lock. Transaction khóa hai users theo thứ tự
ID trước khi đọc toggle; tránh deadlock của các follow ngược chiều và trigger update
counters. INSERT/DELETE follows để trigger hiện có làm counters, không tự cộng/trừ.
P2002/P2034 → 409 FOLLOW_CONFLICT, không retry. Callback hoàn tất nhưng commit lỗi →
503 COMMIT_OUTCOME_UNKNOWN, không toggle lần hai; đọc lại isFollowing để đối soát.

## Kiểm thử thực tế

Lệnh từ root:

```powershell
npm.cmd run test:user-write --prefix backend
npm.cmd run test:user-read --prefix backend
```

| Trường hợp write | Kết quả |
| --- | --- |
| Model tương thích Next, normalization, whitelist, users/profile atomic upsert | PASS |
| Validation/firstIssue, session thiếu/sai/hết hạn/trùng cookie, Origin, cấm PUT người khác | PASS |
| Duplicate email/username đúng message và rollback | PASS |
| Native multipart, PNG/JPEG/WebP dù MIME giả, File đúng 2 MiB/vượt ngưỡng, tổng 3 MiB, chunked, duplicate fields, URL giả | PASS |
| Regression Auth malformed JSON/duplicate/session, User GET và no-store | PASS |
| Upload lỗi không ghi DB; adapter chưa cấu hình trả 503 | PASS |
| Vi phạm PK thật sau user update/profile upsert: rollback cả hai, dọn ảnh mới | PASS |
| Xóa ảnh cũ sau commit, bỏ qua seed URL ngoài project | PASS |
| Avatar đồng thời và request không avatar giữ ảnh đã commit | PASS |
| Cleanup lỗi sau commit vẫn thành công, giữ DB reference | PASS |
| Profile commit không xác định: actual commit và actual rollback đều giữ ảnh, một lần thực thi | PASS |
| Follow/unfollow, target sai/self/missing, DTO và trigger counters | PASS |
| Hai toggle đồng thời và follow ngược chiều, counters không lệch | PASS |
| Unique conflict thật rollback follow và counters, không retry | PASS |
| Follow đã commit nhưng mất acknowledgement: 503 và không toggle lần hai | PASS |
| User bị xóa/JWT cũ, error/log không lộ dữ liệu nhạy cảm | PASS |

Guard từ BE02 từ chối Supabase trước kết nối, pin/xác minh
`127.0.0.1:5432/novely_restore_test`. Fixture synthetic được dọn bằng ID trong finally;
kiểm tra không còn users/profiles/follows fixture; bộ read cũng dọn novels/reviews.
Ảnh giả nằm trong Map in-memory và được clear khi kết thúc, không chạm Storage thật.
Sequence Local có thể tăng, không reset. Không thay dữ liệu ứng dụng có sẵn.

## Quyền DB tối thiểu cần review

Đây là phạm vi dự kiến theo query/trigger hiện có, **chưa cấp quyền**, cần kiểm chứng
bằng runtime role riêng/RLS trước tích hợp. Tính cùng quyền SELECT của Auth/Read đã duyệt:

| Đối tượng | Quyền/cột cần xét |
| --- | --- |
| public schema | USAGE |
| users | SELECT user_id/username/role cho session và row locks; SELECT count_following/count_follower cho trigger; UPDATE username/email/updated_at cho profile và UPDATE hai counters cho trigger |
| profiles | SELECT user_id/avatar và các cột profile đã duyệt ở BE03.3; INSERT user_id/bio/birthday/gender/phone_number/fb_link/avatar; UPDATE các cột hồ sơ trên, không user_id |
| follows | SELECT follower_id/follow_id; INSERT follower_id/follow_id; DELETE; không cần UPDATE hoặc TRUNCATE |
| sequences | Hai endpoint này không tạo identity users hoặc sequence-backed follow/profile, không đề xuất thêm sequence grants |

RETURNING và ON CONFLICT của Prisma cần SELECT phù hợp; phải xác minh SQL thực tế
dưới role hạn chế trước chốt grants. Không xin GRANT ALL, ownership, BYPASSRLS hoặc
quyền UPDATE role/hash. UPDATE ít nhất một cột users cũng là điều kiện cho FOR UPDATE.

Audit chỉ đọc Local xác nhận `trg_follows_count` là **SECURITY INVOKER**. Trigger cần
SELECT/UPDATE counters trên actor và target, không chỉ actor; policy owner-only thông
thường có thể chặn update counter target. Quyền gọi HTTP không tự chứng minh an toàn
RLS/column grants. Cần thiết kế và review riêng để không mở quyền sửa hồ sơ target;
không tự đổi trigger thành SECURITY DEFINER hoặc dùng auth.uid() cho JWT riêng.

**Giới hạn kiểm chứng:** kết nối Local có superuser=true, bypassrls=true; không có
role runtime Novely LOGIN hạn chế riêng trong kết quả audit. Những role LOGIN hạn chế
khác không thuộc task nên không SET ROLE/đổi grants. Test chứng minh trigger/counters
và rollback thực tế, chưa chứng minh allowlist tối thiểu hoặc RLS. Không tạo role hay
đổi quyền Local/Production trong lượt này.

## Gate trước tích hợp và giới hạn còn lại

1. **Storage thật chưa nối:** hiện chỉ có DI `createApp({avatarStorage})` và adapter giả
   trong test. Mặc định upload fail closed 503 STORAGE_UNAVAILABLE; update không có
   avatar/follow vẫn hoạt động Local. Cần duyệt adapter thực tế độc lập (ưu tiên fetch
   native REST, không dependency mới), URL/bucket/key server-only ngoài Git và quyền
   Storage trước wiring vào startup. Không cần gửi key qua chat. Chưa dùng credential
   production có sẵn, chưa upload/xóa ảnh production; chưa nghiệm thu Storage thật.
2. Adapter thật phải kiểm tra canonical project origin, bucket avatars, actor/UUID;
   upload upsert:false, không xóa URL seed/external. Lỗi upload mất acknowledgement
   hoặc lỗi cleanup có thể để ảnh dư; cần đối soát inventory với DB khi trạng thái ổn
   định, không tự xóa theo suy đoán. Không có durable cleanup queue/journal vì ngoài scope.
3. Mọi writer vào cùng avatar cần cùng protocol khóa/không tái sử dụng key. Next action
   hiện tại chưa cutover và chưa dùng lock này: không cho hai luồng ghi avatar cùng
   hoạt động với cleanup thật trước khi review phối hợp; có thể giữ ảnh cũ để đối soát
   trong giai đoạn chuyển tiếp. Không sửa Next trong lượt này.
4. Cần role/column grants/RLS được review và kiểm chứng riêng như trên. Production
   vẫn guard Foundation read-only genres, không đổi quyền/DB để làm test PASS.
5. Client/BFF tương lai phải hiểu COMMIT_OUTCOME_UNKNOWN, không retry tự động follow
   hoặc coi mọi 503 là rollback; tải lại trạng thái trước thao tác tiếp. Chưa cutover UI.
6. Không có lỗi chặn bộ Local hiện tại. Chưa đủ điều kiện nghiệm thu tích hợp production
   cho hai endpoint. Không mở BE03.5, thay Vercel, schema, migration hoặc credential.

## File thay đổi

- `backend/src/modules/users/profile-model.mjs` — helper portable từ model hiện có.
- `backend/src/modules/users/profile-input.js` — bounded native JSON/multipart/validation.
- `backend/src/modules/users/avatar.js` — validation/key và contract adapter, default fail closed.
- `backend/src/modules/users/users-write.repository.js` — projection, row locks và DML trong tx.
- `backend/src/modules/users/users-write.service.js` — transaction, cleanup, toggle và outcome handling.
- `backend/src/modules/users/users.routes.js` — hai write routes, actor/Origin/no-store.
- `backend/src/modules/auth/auth.service.js` — export lại helper unique dùng chung.
- `backend/src/app.js` — parser routing và inject adapter/logger.
- `backend/user-tests/user-profile-write.test.js` — HTTP/Prisma/storage fake tests và cleanup.
- `backend/package.json` — script write riêng, script read chọn đúng file, không đổi dependencies.
- `backend/README.md` — hướng dẫn API/giới hạn adapter.
- `docs/be03-4-user-profile-write-acceptance.md` — báo cáo này.

Không commit/push. Cache Microsoft untracked có sẵn giữ nguyên, không thuộc task.

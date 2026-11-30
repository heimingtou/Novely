# BE06.1 — Đặc tả đề xuất Social & Interaction

Ngày 30/11/2026, branch `feature/social-interaction`. **Chỉ khảo sát và đặc tả để
review; chưa triển khai hoặc nghiệm thu API BE06.** Đầu lượt Git chỉ có
`Microsoft/` untracked; giữ nguyên. Không đọc env/secret, kết nối cloud/DB,
chạy test hoặc thay source/schema/quyền trong lượt này.

## 1. Cơ sở

Đã đọc [AGENTS](../AGENTS.md), [Foundation build](backend-final-build-verification.md),
[migration Production](be02-4-production-acceptance.md),
[migration README](../database/migrations/README.md),
[Auth](be03-2-authentication-acceptance.md),
[Auth browser](be03-5b-browser-auth-user-acceptance.md),
[BE04 activation](be04-6-novel-chapter-staging-acceptance.md),
[BE04 browser](be04-7-novel-chapter-browser-acceptance.md),
[BE05 Local](be05-2-to-4-library-reading-acceptance.md),
[BE05 activation](be05-5-library-reading-staging-acceptance.md) và
[BE05 browser](be05-6-library-reading-browser-acceptance.md).
Không có báo cáo riêng tên BE01; tài liệu Foundation là bằng chứng hiện có.

Nguồn chuẩn là [Prisma chuyển tiếp](../backend/prisma/transition/schema.prisma),
[expand migration](../database/migrations/20261125_01_expand_legacy.sql), manifest
[Library](../backend/src/database/staging-library-plan.json) và
[policies](../backend/src/database/staging-library-policies.json).
Đã đối chiếu phần **DDL/function, không row data** trong artifact ignored
`backend/.local/staging/legacy.schema.sql` của BE02.4. Không đưa dump vào Git.
`database/schema.sql` là thiết kế đích database rỗng: functions/counters của nó
khác legacy; không dùng thay schema 21 bảng đang chạy.

Quyền hiện tại dưới đây là **theo artifacts BE05 đã nghiệm thu**, không phải một
lượt audit live mới. Cần preflight lại trước activation sau này. Trạng thái cũ
`LOCAL_CANDIDATE_NOT_ACTIVATED` trong manifest không phủ định receipt activation.

## 2. Ma trận hiện trạng

| Chức năng | Source/bằng chứng | Thực tế |
| --- | --- | --- |
| Like novel | [detail page](../src/app/novels/[id]/page.js), [NovelActions](../src/components/novel-detail/NovelActions.jsx) | Detail chỉ hiển thị ❤ count; NovelActions chỉ bookshelf/share, **không có nút like/write API** |
| Like chương/cảm xúc | [ReaderDiscussion](../src/components/reader/ReaderDiscussion.jsx) | `love/like/wow` mutually exclusive trong localStorage; guest bấm được; không có DB reaction type |
| Bình luận chương | ReaderDiscussion, [reader-model](../src/lib/reader-model.mjs) | Session thật qua useDemoSession; nội dung trim, textarea tối đa1500, UUID/date/name local, giữ100 mới nhất. Chưa reply/edit/server; mọi local item đều có nút xóa, không kiểm chủ sở hữu |
| Storage Discussion | [ReadingPage](../src/components/reader/ReadingPage.jsx) | `novely:v1:<slug>:chapter:<number>:comments/reaction`, chưa namespace account; BE05 cố ý không thay. Không được coi dữ liệu local này là dữ liệu account |
| Review/rating novel | [ProfileContent](../src/components/user-profile/ProfileContent.jsx), [users repository](../backend/src/modules/users/users.repository.js), [users service](../backend/src/modules/users/users.service.js) | Profile thực dùng DB reviews tối đa20, chỉ novel published, DTO id/title/href/rating/content/date. Detail có average/reviewCount; không có form tạo/sửa review |
| Review demo | [ProfileTabs](../src/components/user-profile/ProfileTabs.jsx) | Mảng review hardcoded; route users thực import ProfileContent, không import ProfileTabs. Không chuyển demo sang DB |
| Lượt xem | [novels repository](../backend/src/modules/novels/novels.repository.js), [presenters](../backend/src/modules/novels/novel-presenters.js) | Đọc interact_novel.view/chapter.count_view; chưa có write/view tracking trong routes/services hiện hành. GET reader/đọc tiếp BE05 không tự tăng view |
| Xếp hạng | [novels service](../backend/src/modules/novels/novels.service.js) | Trending theo total view, top-rated theo average rồi số review, most-followed qua bookshelf aggregate BE05; không phải thuật toán daily mới |
| Card/Home DTO | [presenters Next](../src/server/presenters.js), novel-presenters backend | Card `likes` mang nghĩa views (icon mắt), `hearts` là novel likes; không đổi tên DTO làm đảo số liệu |
| Writer statistics | [writer repository](../backend/src/modules/novels/writer.repository.js), [read service](../backend/src/modules/novels/writer-read.service.js) | Đọc total demographics, daily views/votes; tối đa30 published chapters cho engagement/comments. `daily.readers` hiện dùng count_view, không phải unique readers; readers tổng từ narrow progress aggregate BE05 |
| Xóa Writer | [write repository](../backend/src/modules/novels/writer-write.repository.js) | Child-first comments/chapter_likes; xóa novel descendants, FK cascade private rows. Không được phá quyền cleanup đã nghiệm thu |
| Forum | `src/components/forum/*` | Module riêng BE07; không gộp posts/comments/likes Forum vào BE06 |

Không tìm thấy module Social hoặc API mutation social trong
[routes Express](../backend/src/routes.js)/`src/app/api`; các services Next hiện
chủ yếu chuyển public catalog và Auth/User/Library sang Express.

## 3. Dữ liệu, constraints và counter

| Bảng | Khóa/constraints chuyển tiếp | Hệ quả |
| --- | --- | --- |
| novel_likes | PK(user_id,novel_id), created_at, FK user/novel CASCADE | Một like/user/novel; unique là chống duplicate bền vững |
| chapter_likes legacy | PK(user_id,chapter_id), created_at, FK CASCADE | **Giữ nguyên**; không có trường reaction. Prisma không map model này; dùng raw parameterized query qua repository hiện có, không thêm model/schema chỉ để truy cập |
| comments | comment_id bigint IDENTITY; user/chapter/parent; content; created/updated/deleted_at; trimmed content1..5000, parent!=self | API comment ID là decimal string, không Number(BigInt). UI hiện giới hạn1500, đề xuất giữ1500 (code points) và kiểm phía server |
| comments parent | FK cũ parent→comment CASCADE và migration bổ sung composite(parent_id,chapter_id)→(comment_id,chapter_id) CASCADE | Không reply khác chương; hard-delete cha xóa cả descendants. DB không tự chống chu kỳ nhiều node; cấm sửa parent/chapter/user sau tạo |
| reviews | review_id integer IDENTITY; UNIQUE(user_id,novel_id); rating smallint CHECK1..5; content nullable; updated_at do migration bổ sung | Một review/user/novel, có thể rating-only; chưa có giới hạn text DB. Length API cần duyệt |
| interact_novel | PK novel_id; view bigint; age/gender integer buckets; CHECK>=0; CASCADE | Không lưu viewer/event/receipt. Không thể chứng minh unique views hoặc dedupe xuyên restart/thiết bị |
| interact_novel_day | PK(novel_id,day); count_view/count_like integer CHECK>=0; CASCADE | Không lưu event timestamp/actor; không tự suy ra event semantics từ tên cột |
| novels/chapters | count_like legacy; chapters.count_view/count_comment; CHECK counters>=0 | Chapter.count_like không nằm trong Prisma Chapter model; raw query như BE04 |

**Functions legacy được bảo toàn bởi migration**, manifest có owner postgres,
SECURITY INVOKER và fingerprint exact:

- `trg_novel_likes_count`: AFTER INSERT/DELETE/UPDATE OF novel_id; decrement
  `GREATEST(old-1,0)`, increment new. `trg_chapter_likes_count` tương tự chapter.
- `trg_comments_count`: AFTER INSERT/DELETE/UPDATE OF deleted_at,chapter_id;
  trừ OLD active, cộng NEW active. Đếm **mọi active row gồm reply**, không chỉ root.
  Soft delete cha không tự soft-delete replies. Update content chỉ timestamp,
  không kích counter delta nếu không ghi deleted_at/chapter_id.
- `set_updated_at`: comment BEFORE UPDATE hiện có; review BEFORE UPDATE do
  expand migration thêm. Không lấy timestamp client làm timestamp DB.
- `recalc_counters()` sửa toàn bảng follows/likes/comments; **không gọi từ API**.
  Nó không phải cơ chế đồng bộ thường xuyên hay quyền runtime cần cấp thêm.
- Không có trigger ghi lượt xem, daily like hoặc review average/count.
  Average/count review đang tính từ reviews; không tạo counter mới.

Chỉ insert/delete like và soft-delete comment trong service, **không cộng/trừ
counter lần nữa**. Duplicate insert ON CONFLICT DO NOTHING không tăng counter;
DELETE chỉ giảm khi có row. Clamp legacy có thể che drift, nên test so count
thực, không chỉ assert>=0. Legacy row/counter lệch không tự recalc/sửa dữ liệu
trong implementation; báo audit riêng. Các test `database/tests/reconciliation.sql`
nhắm schema đích không thay thế test trigger chuyển tiếp; dùng thêm
`database/tests/be02_4-compatibility.sql` làm tham chiếu.

## 4. Quy tắc đề xuất cần review

Các mục dưới đây **là đề xuất mới**, không suy từ demo thành nghiệp vụ đã duyệt.

1. Guest đọc comments/reviews/counts của public novel/chapter; không like,
   bình luận hoặc review cloud. Guest reaction cũ chỉ local cho tới khi duyệt mapping.
2. Reader/author/admin được like và tạo nội dung cá nhân như nhau. Author không
   mặc nhiên được sửa review/comment người khác. Owner được edit/soft-delete
   comment; admin được soft-delete moderation, không giả tác giả edit content.
   Đề xuất không author self-review; cần duyệt. Self-like cũng chưa có luật cấm.
3. Review PUT upsert theo user/novel, không tạo thứ hai; sửa rating/content giữ
   created_at, cập nhật updated_at. DELETE own review hard-delete. Admin removal
   theo ID là tùy chọn moderation riêng, chưa triển khai dashboard BE08.
4. Đề xuất soft-delete comment giữ tombstone và replies, không trả content/name
   của row đã xóa. Không tạo reply vào parent deleted. API chỉ cho reply **một
   cấp** vào root để đơn giản, nhưng legacy có thể sâu hơn: đọc replies phân trang
   theo direct parent ở mọi depth, không truncate/xóa legacy; UI sâu cần duyệt.
   Không expose restore/hard-delete comment API. DB hard cascade vẫn phục vụ Writer.
5. Comment body plaintext trim1..1500 code points; review rating integer1..5,
   content nullable, đề xuất trim<=3000 code points, empty→null. Unicode count
   thống nhất Next/Zod/backend, không cho HTML thực thi. Không nhận counters,
   userId/role, createdAt, deletedAt hoặc parent/chapter mới trong PATCH.
6. Draft/unpublished/deleted target trả404 cho public social APIs, kể cả author
   muốn tương tác qua public route. Writer preview/cleanup giữ riêng. Đề xuất
   cho owner xóa like/review đã có khi novel unpublish nhưng không cho đọc draft;
   response tối giản, không lộ target. Không cho edit nội dung trên draft.

### Định nghĩa view và daily votes — chưa có nghiệp vụ thực tế

Đề xuất view = một lần **mở chapter published ở client và nội dung đã hiển thị**;
không tính prefetch, metadata, SSR GET, detail novel, autosave hoặc restore tiến độ.
Một accepted view tăng chapter.count_view, total novel.view và day.count_view
trong cùng transaction, ngày DB UTC. Reload có thể là view mới. Không gọi đó là
unique readers; Writer readers vẫn theo reading_progress BE05.

Đề xuất ban đầu chỉ ghi total/unknown demographic buckets; không suy đoán tuổi/
giới từ client. Việc gán buckets cho user từ profiles cần duyệt quy tắc thời
điểm tuổi, unknown và ý nghĩa phân phối. Guest view mutation vẫn yêu cầu Origin.
Không được đặt actor giả hoặc coi cookie anonymous là session xác minh.

Schema không có idempotency receipt/viewer key: không bảo đảm chống duplicate
view request sau reload/network retry/multiple instances. Frontend chỉ gửi một
lần mỗi mount/route generation, không retry khi unknown commit; đây là best-effort,
không chống gian lận. Nếu cần dedupe mạnh hoặc chống spam guest, dừng để review
yêu cầu; không tự thêm bảng/dependency/in-memory framework hoặc tuyên bố exactly-once.

`interact_novel_day.count_like` chưa có writer. Đề xuất số **new like insert**
của ngày UTC, không decrement khi unlike ngày sau để tránh âm/daily mất nghĩa.
Re-like cùng ngày vẫn là event mới; nếu muốn unique daily hoặc net likes cần
quyết định khác. Không backfill từ legacy created_at và không tự quy cả chapter
like lẫn novel like vào một daily vote: đề xuất chỉ novel likes, cần duyệt.

## 5. API candidate và DTO

Base `/api/v1`, envelope `{data,meta?}` / `{error:{code,message}}` theo Foundation.
Public GET không forward cookie qua BFF; trạng thái own được tách GET `/me`.
Các endpoint sau là **candidate**, không phải danh sách đã được duyệt để code.

| Method/path | Input → data | Auth |
| --- | --- | --- |
| GET /novels/:id/likes | → `{novelId,count}` | Guest |
| GET /novels/:id/likes/me | → `{novelId,liked}` | Session |
| PUT /novels/:id/likes/me | `{}` → `{novelId,liked:true,count}` | Session |
| DELETE /novels/:id/likes/me | → `{novelId,liked:false,count}`; hidden target count omitted | Session |
| GET /chapters/:id/likes | → `{chapterId,count}` | Guest |
| GET /chapters/:id/likes/me | → `{chapterId,liked}` | Session |
| PUT /chapters/:id/likes/me | `{}` → `{chapterId,liked:true,count}` | Session |
| DELETE /chapters/:id/likes/me | → `{chapterId,liked:false,count}` | Session |
| GET /chapters/:id/comments | `parentId` absent=root, otherwise direct replies; page/limit → Comment[] | Guest |
| POST /chapters/:id/comments | `{content,parentId?:string|null}` → Comment,201 | Session |
| PATCH /comments/:id | `{content}` → Comment | Owner |
| DELETE /comments/:id | soft delete → `{id,deleted:true}`; repeat idempotent | Owner/admin candidate |
| GET /novels/:id/reviews | page/limit → `{items,summary:{count,average}}` | Guest |
| GET /novels/:id/reviews/me | → Review or null | Session |
| PUT /novels/:id/reviews/me | `{rating,content?:string|null}` → Review,200 upsert | Session |
| DELETE /novels/:id/reviews/me | → `{deleted:true}` even if absent | Session |
| POST /chapters/:id/views | `{}` → `{recorded:true}`; no viewer/demographics | Guest candidate |

Comment DTO: `{id:string,chapterId,parentId:string|null,author:{id,username,avatar}|null,
content:string|null,deleted:boolean,createdAt,updatedAt,replyCount}`. Deleted rows
chỉ tombstone nếu cần giữ thread; không trả nội dung gốc hoặc author identity.
Không lấy author name từ client. Profile/avatar chỉ public whitelist, không email,
phone, birthdate, passwordHash, danh sách người like hoặc reader identifiers.

Review DTO: `{id,novelId,author:{id,username,avatar},rating,content:string|null,
createdAt,updatedAt}`. Summary average null khi0 reviews, round1 decimal như detail;
raw count/rating numeric, không thay public card formatted DTO hiện có.
Me/actions no-store; không cache shared user-specific DTO. UTC ISO dates;
comment bigint decimal string tới giới hạn signed bigint, không JSON BigInt;
novel/chapter/review route IDs positive int32. Legacy negative fixture IDs không
được remap hay dùng làm user input mới; audit riêng nếu data thật dùng ID âm.

Pagination page>=1, limit default20/max100; comments direct siblings ordered
created_at DESC,id DESC; reviews created_at DESC,review_id DESC. Meta
`{page,limit,total,totalPages}` cùng style BE05. Không trả recursive tree vô hạn;
replyCount đếm theo visibility đã duyệt, tombstone không tính active count.
Không mặc nhiên thêm search/sort/filter mà UI chưa dùng. Status mutation response
không kèm subtree lớn. Comment tạo mới không có schema idempotency key: duplicate
POST có thể tạo hai comments; UI disable pending, không tự retry, phải ghi giới hạn.

Errors:400 `BAD_ID`/`BAD_QUERY`/`VALIDATION_ERROR`,401 `UNAUTHORIZED`,403
`ORIGIN_DENIED`/`FORBIDDEN`,404 `NOT_FOUND`,409 `WRITE_CONFLICT`/
`PARENT_DELETED`/`REPLY_DEPTH_UNSUPPORTED`,503 `COMMIT_OUTCOME_UNKNOWN` hoặc
`BACKEND_UNAVAILABLE` theo nguyên nhân. Nội dung Việt: `Vui lòng nhập nội dung
bình luận.`, `Bình luận tối đa 1.500 ký tự.`, `Điểm đánh giá phải từ 1 đến 5.`,
`Bạn không có quyền thực hiện thao tác này.`. Không trả SQL/constraint/stack.
Không expose lỗi unique cho likes/upsert review; FK race mapped404/409 đúng target.

## 6. Transaction, concurrency và delete

Tái sử dụng [transaction runner](../backend/src/database/transaction.js),
[actor context](../backend/src/database/actor-context.js), DB session user và
module repository/service/router hiện có; jose/Zod stack giữ nguyên.
Actor từ DB trong transaction; role từ JWT/client không quyết định quyền.

Thứ tự dự kiến: xác minh actor/lock user hiện có → advisory lock(505,novelId)
giống BE04/BE05 → recheck published/membership → lock parent/comment khi cần →
mutation + trigger + optional daily aggregate → commit. Guest view không có user
lock/context; vẫn dùng cùng novel advisory lock và recheck chapter. Không row-lock
novel của reader bằng invoker FOR UPDATE vì RLS tác giả có thể che row.

PUT likes desired state + unique key, DELETE desired absence; không toggle hoặc
blind retry. Review upsert unique user/novel, không đổi author/target, concurrent
PUT last committed value thắng (chưa có CAS requirement). PATCH comment tương tự;
nếu cần edit conflict detection phải review version semantics trước.
Reply-create vs parent-delete được serialize qua novel/parent locks; cấm sinh
reply vào tombstone. Writer delete dùng cùng lock nên không orphan counters.
Trigger chạy trong transaction, rollback cả row/count/daily; không compensate
bằng phép cộng ngược khi commit outcome unknown. 40P01/40001 trả conflict theo
pattern BE04, không tự retry mutation toàn workflow.

FK xóa user có thể cascade active replies của user khác nếu comment cha bị xóa;
đây là semantics DB hiện có, không hứa bảo tồn qua hard-delete user (không API BE06).
Writer xóa chapter/novel hard-delete descendants đúng source, không thay bằng
soft-delete để né RLS; giữ SET NULL progress và cascade BE05.

## 7. Quyền runtime và admission candidate

Baseline `supabase-library-staging`: role `novely_auth_staging`,21 tables,
44 policies,156 column-privilege rows,12 functions,13 table DELETE grants,
0 sequence rights theo [nghiệm thu BE05.5](be05-5-library-reading-staging-acceptance.md).
Manifest hiện cho comments SELECT(chapter_id,created_at,deleted_at), reviews
SELECT(review_id,user_id,novel_id,rating,content,created_at); novel_likes chỉ
SELECT(novel_id), chapter_likes chỉ SELECT(chapter_id); các bảng này đã có
descendant DELETE của Writer. Chưa có social INSERT/UPDATE hoặc view increments.

**Gate counter quan trọng:** trigger legacy là INVOKER, UPDATE novels/chapters
chịu USING owner/admin của BE04. Thêm INSERT like/comment của reader không làm
trigger được quyền update truyện người khác. `pg_trigger_depth()>0` trong WITH
CHECK không vượt USING. Không nới UPDATE counters toàn runtime hoặc bỏ USING
owner để PASS. Không thay trigger legacy thành definer một cách tự động.

Đề xuất ưu tiên narrow SECURITY DEFINER write functions bao đúng một workflow
like/comment/view có counter, actor từ transaction context và DB user; không
nhận actor/role/userId/counter tùy ý. Owner quyền đủ audit; schema-qualified tất
cả relations, search_path=pg_catalog, input whitelist/visibility/ownership kiểm
**trong function**, không chỉ service. Context do backend đáng tin thiết lập;
không cấp DB credential runtime cho browser, không quảng cáo GUC chống được một
client có credential runtime đã bị lộ. Views guest chỉ function riêng, không giả
actor. Không grant direct INSERT/UPDATE counter-bearing tables ngoài workflow.

| Nhóm | Delta candidate tối thiểu |
| --- | --- |
| Public comment reads | SELECT thêm comment_id,parent_id,user_id,content,updated_at; không thêm private users fields. RLS public-target/active+tombstone theo quyết định review; Writer vẫn cần SELECT nhìn descendants draft để DELETE có điều kiện |
| Own like state | Thêm SELECT user_id chỉ nếu repository cần, thay broad like read policy khi mở identity columns: own actor OR authorized Writer cleanup; public count đọc counter sẵn có, không list liker IDs |
| Reviews | SELECT updated_at; INSERT(user_id,novel_id,rating,content), UPDATE(rating,content) với own/public predicates nếu invoker CRUD được chọn; own DELETE policy bổ sung. Owner không được sửa row user/target. Admin-delete chỉ sau review |
| Counter mutations | EXECUTE đúng narrow functions đã duyệt; không direct UPDATE counters hoặc generic SQL function. Function thực hiện trigger work dưới audited owner |
| View/daily | Chỉ narrow function tăng numeric counters atomic theo định nghĩa đã duyệt, không grant runtime arbitrary increments/demographic writes |
| Identity | Giữ IDENTITY/default; kiểm LOGIN thật xem cần quyền sequence riêng không. Không mặc định grant ALL SEQUENCES; function owner có thể sinh IDs mà runtime không cần sequence rights |

Permissive policies OR với nhau: không chỉ thêm own-policy vào SELECT USING(true)
rồi tuyên bố privacy. Existing Writer descendant DELETE cho author/admin là
cleanup quyền DB, **không** quyền moderation API; có thể vẫn xóa review người
khác ở mức runtime SQL. Admission phải mô tả union này trung thực, không tuyên bố
own-only toàn bộ social DELETE. Nếu yêu cầu DB bảo vệ own-only tuyệt đối cần
proposal refactor cleanup hẹp riêng, duyệt trước, không vô hiệu BE04 tự phát.

Giữ nguyên8 own policies bookshelf/progress,2 aggregate BE05, create-novel
function/promotion BE04 và Auth guard. Không tăng quyền Next/Supabase anon/authenticated.
Candidate mới dự kiến `supabase-social-staging` **chưa triển khai**; mode Library,
Auth/Novel và Production verifier không nới. Sau quyết định nghiệp vụ mới chốt
exact counts/ACL/functions/policies/hashes, direct/effective EXECUTE, PUBLIC và
default ACL, RLS flags, owner/search_path, function body semantics và inverse
recovery đúng net-new grants. Không invent counts trước có SQL candidate.

## 8. Frontend integration tối thiểu cần duyệt sau backend

- `ReaderDiscussion.jsx`: đọc server comments bằng real chapterId, bỏ local
  comments/reaction write path đã migrate; session thật, ownership buttons,
  pagination/replies/edit theo control được duyệt. Không import v1/demo vì không
  biết actor; dữ liệu local cũ giữ nguyên chưa xóa. Demo text phải đổi đúng thực tế.
- `ReadingPage.jsx`/reader server page: truyền numeric IDs đã có BE05 vào
  Discussion, guest view sender sau render thực, generation/account isolation.
  Không nối view vào progress autosave hoặc ghi từ server render/prefetch.
- `NovelActions.jsx`/detail page: hiện không có like/review form. Nối backend
  không tự tạo control mới: cần duyệt vị trí tối thiểu hoặc để API backend-only.
  Không dùng nút bookshelf làm like; không đổi layout/CSS/theme/routing/framework.
- Bổ sung server-only social adapter và Server Actions dùng
  `backend-auth-user.js`, whitelist, Origin, no-store, expected-account comparator
  giống `src/app/library/actions.js`. Public read không cookie; own-state tách.
  Không cache private liked-state giữa accounts; pending disable và không retry.
- ProfileContent/BE03 reviews DTO chỉ regression và revalidation; ProfileTabs demo
  không tích hợp thành nguồn DB. Home/Writer giữ DTO, thứ tự/mapping/count limits
  hiện có; không biến BE06 thành Analytics BE08.
- Ba reactions không thể map mất thông tin vào binary like: lựa chọn cần review
  là giữ local UI riêng được namespace account, hoặc duyệt một nút like DB và bỏ
  hai loại không hỗ trợ. Không tự map cả ba thành like; không thêm reaction column.

## 9. Checkpoints và gates nghiệm thu đề xuất

| Checkpoint | Công việc/gate |
| --- | --- |
| BE06.2 | Chốt quyết định mục10; likes novel/chapter idempotent, DTO/GET own/count, counter gate restricted LOGIN Local trước |
| BE06.3 | Comments CRUD/soft delete/replies và reviews upsert/own delete; Unicode, BigInt, permission, parent semantics |
| BE06.4 | View/daily semantics đã duyệt; statistics/rankings regression, exact security candidate/recovery Local; không tự gộp guest tracking nếu còn blocker |
| BE06.5 | Review SQL/grants/RLS/functions/admission trước activation Staging, target/TLS/baseline/rollback/inverse; nghiệm thu runtime LOGIN thực, fixture cleanup; Production ngoài phạm vi |
| BE06.6 | Duyệt component changes, browser production build Staging, full lint/build/scoped regression, bàn giao báo cáo; không đánh dấu toàn BE06 PASS trước browser gates |

Test bắt buộc theo phạm vi, không lặp toàn Foundation:

- Duplicate/concurrent PUT/DELETE likes một user và nhiều users; counter bằng
  rows thực; own unlike không xóa like B; không sửa user/chapter/novel/counter;
  chapter legacy preserved; reader khác author trigger phải thực sự tăng count.
- Reply cross-chapter/self/cycle/depth legacy; parent deleted/concurrent reply;
  soft-delete root giữ replies, counters active; deleted content không lộ;
  content-only PATCH không cộng counter; owner/admin/author/guest permission.
- Review unique concurrent upsert,1..5/null/empty/Unicode/oversize, self-review
  theo quyết định, own edit/delete, rating/count/profile/top-rated cập nhật đúng.
- View prefetch/SSR không ghi; accepted view cập nhật3 nơi atomic/day UTC,
  concurrent upsert day đầu, int overflow rollback, guest Origin, deleted/draft,
  retry/unknown semantics trung thực; daily likes theo định nghĩa đã duyệt.
- Runtime LOGIN NOSUPERUSER/NOBYPASSRLS thật: direct/effective grants, counter
  tampering, no-context/auth spoof, private user/like identities, definer wrong
  owner/search_path/PUBLIC EXECUTE negative guards, function fingerprints.
- BE03 register/login/profile/avatar/follow, session stale account comparator;
  BE04 Writer delete chapters/novels có interactions của nhiều readers, draft
  privacy, deadlocks/concurrent delete, content sync/counters/statistics;
  BE05 own-only SQL actor A/B/no-context, pool context reset, CAS/history/
  bookshelf aggregates/SET NULL/cascade vẫn PASS, không SELECT rộng để sửa lỗi.
- Transaction rollback (row/trigger/daily), failure trước commit vs unknown
  commit; no blind retry. Comment/view POST không hứa idempotent nếu schema thiếu.
- Synthetic marker riêng, baseline count/hash21 bảng và fingerprints metadata;
  cleanup đúng row/object do test tạo, không reset sequences, giữ manual/genres5/6.
  Browser multi-account/context, không import demo, empty state, no stale private
  cache, build/full-src lint/diff-check; không cần test Storage lại ngoài regression.

## 10. Quyết định cần review trước triển khai

1. Binary likes và ba cảm xúc: giữ local riêng hay sửa controls tối thiểu? Guest
   reaction local có tiếp tục không? Có cho self-like không?
2. Soft-delete comment/tombstone, reply mới tối đa1 cấp và đọc legacy sâu; admin
   moderation, quyền author với comment của người khác; không mặc nhiên hard-delete.
3. Review upsert/own delete, self-review author, text max3000, admin removal và
   vị trí control mới (hiện không có review form/like novel).
4. View khi client hiển thị chapter, reload tính mới, guest có được ghi không,
   UTC, unknown demographics; chấp nhận giới hạn dedupe/abuse hay hoãn tracking?
5. Daily votes = novel-like insert events (không unlike decrement) hay định nghĩa
   khác? Không suy diễn từ label biểu đồ; không gộp chapter likes chưa duyệt.
6. Duyệt narrow definer workflows để vượt gate INVOKER counter một cách có
   kiểm soát, thay vì nới direct UPDATE; union cleanup Writer vẫn tồn tại. Exact
   SQL/manifests/recovery sẽ trình checkpoint security, chưa cấp quyền cloud.

Lượt BE06.1 chỉ thêm tài liệu này; chưa chạy test, chưa đánh dấu nghiệp vụ đề xuất
đã được duyệt, chưa thay process Next/Express đang bàn giao BE05.6.

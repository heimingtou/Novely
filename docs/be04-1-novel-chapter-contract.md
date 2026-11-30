# BE04.1 — Phân tích và hợp đồng Novel & Chapter

Ngày 29/11/2026. Khảo sát trên `feature/novel-chapter`, HEAD `8fad0d0`.
**Đặc tả để review; chưa triển khai API BE04.** Chỉ đọc source, tài liệu và metadata
audit đã lưu; không kết nối Supabase, chạy test/build, đọc credential hoặc thay đổi
database/Storage/Vercel. Working tree ban đầu chỉ có cache `Microsoft/` untracked.

Quy ước: **Hiện có** là hành vi tìm thấy trong source; **đề xuất** là hợp đồng
Express/thay đổi kỹ thuật cần review; **chưa có** không được coi là nghiệp vụ đã duyệt.
Không lấy giới hạn bản demo hoặc schema đích thay cho ứng dụng đang chạy.

## 1. Cơ sở và kiến trúc tái sử dụng

- Đã đọc [AGENTS.md](../AGENTS.md). Lượt này không viết code Next.js. Khi triển khai
  adapter phải đọc hướng dẫn Next đang cài như AGENTS yêu cầu.
- Foundation: [BE02.4 Production](be02-4-production-acceptance.md),
  [BE02.5](be02-5-supabase-integration.md),
  [chuẩn bị migration](database-migration-preparation.md),
  [đối chiếu schema](database-reconciliation.md). Các mục schema đích trong tài liệu
  cũ không thay thế schema chuyển tiếp đã COMMIT.
- BE03: [hợp đồng](be03-1-auth-user-contract.md),
  [Auth](be03-2-authentication-acceptance.md),
  [User read](be03-3-user-profile-read-acceptance.md),
  [User write](be03-4-user-profile-write-acceptance.md),
  [Storage/quyền Local](be03-5a-auth-user-integration-acceptance.md),
  [Staging activation](be03-5b-staging-activation-acceptance.md),
  [browser integration](be03-5b-browser-auth-user-acceptance.md).
- Express dùng router → service → repository; repository nhận cùng Prisma transaction:
  [routes](../backend/src/routes.js), [transaction](../backend/src/database/transaction.js),
  [Prisma](../backend/src/database/prisma.js). Router hiện chỉ mount health/auth/users,
  **chưa có Novel/Chapter Express API**. Library repository Foundation là tầng dữ liệu,
  không phải một Library API đã tích hợp.
- Tái sử dụng [Auth service](../backend/src/modules/auth/auth.service.js),
  [cookie parser](../backend/src/modules/auth/session.js), JWT HS256/cookie
  `novely_session`, DB session user, Origin allowlist, CORS, error handler và no-store
  theo [User router](../backend/src/modules/users/users.routes.js).
- Actor/role lấy từ DB, không lấy `authorId`, `viewerId`, `role` client hoặc chỉ claim
  JWT. Context RLS là transaction-local qua
  [setActorContext](../backend/src/database/actor-context.js), không giữ trên pool socket.
- Prisma chuyển tiếp: [19 model/21 bảng](../backend/prisma/transition/schema.prisma).
  `chapter_contents`, `chapter_likes`, `chapters.count_like` còn tồn tại vật lý nhưng
  không được model hiện tại biểu diễn. Đọc legacy cần parameterized raw query trong
  repository, chọn cột rõ ràng; không `db push`, regenerate DDL hoặc đổi schema để tiện code.

## 2. Ma trận chức năng thực tế và API đề xuất

Mọi endpoint đề xuất dưới đây có prefix `/api/v1`; không tự triển khai trong BE04.1.

| Chức năng/UI hiện có | Nguồn/hành vi thực tế | Express cần có |
| --- | --- | --- |
| `/`, `/Home`, carousel | [Home](../src/app/Home/page.js), [catalog](../src/server/services/catalog.js): DB published, bảy section; ảnh ngang carousel là asset tĩnh | GET `/catalog/home` |
| Danh sách/filter/sort REST | [GET novels](../src/app/api/novels/route.js), [novels service](../src/server/services/novels.js): page/limit/status/genre/q/sort | GET `/novels` |
| `/search?q=` | [search page](../src/app/search/page.js): trim, lấy phần tử đầu nếu query array, cắt 100 ký tự; có q lấy tối đa 50/title asc, q rỗng lấy 5/popular | Tái dùng GET `/novels`, adapter giữ Card DTO |
| Thể loại navbar, `/novel/:slugOrName` | [navbar](../src/components/navbar/navbar.js), [genre page](../src/app/novel/[id]/page.js): hỗ trợ slug hoặc tên tiếng Việt không phân biệt hoa/thường; tối đa 100 truyện/popular; thể loại lạ trả trang rỗng | GET `/genres` + GET `/novels?genre=slug` |
| Xếp hạng | `trending`, `top-rated`, `most-followed` là các section Home trên pool tối đa 300 truyện, không thấy route ranking/bảng xếp hạng tuần/tháng riêng | GET `/catalog/home`; không thêm API ranking riêng |
| `/novels/:idOrSlug` | [detail page](../src/app/novels/[id]/page.js), [catalog](../src/server/services/catalog.js), [presenters](../src/server/presenters.js): summary, rating, chương published; draft/missing → notFound | GET `/catalog/novels/:idOrSlug` (DTO UI); GET `/novels/:idOrSlug` giữ REST cũ |
| Danh sách chương | [ChapterList](../src/components/novel-detail/ChapterList.jsx): nhận đầy đủ summaries, đảo mới/cũ tại client | GET `/novels/:idOrSlug/chapters` |
| Đọc `/novels/:idOrSlug/chapters/:chapterNumber` | [reader page](../src/app/novels/[id]/chapters/[chapterNumber]/page.js), [chapters service](../src/server/services/chapters.js): content, navigation theo số chương published, không tăng view | GET `/novels/:idOrSlug/chapters/:chapterNumber` + detail DTO |
| `/Writer` | [page](../src/app/Writer/page.js), [dashboard](../src/components/Writer/WriterDashboard.jsx): truyện chính actor, updated desc; tab published/all lọc client; series luôn rỗng và ghi chưa hỗ trợ | GET `/writer/novels` |
| Writer detail/editor | [detail](../src/app/Writer/novels/[id]/page.js), [new/editor](../src/app/Writer/new/page.js), [writer service](../src/server/services/writer.js): draft và published, own/admin | GET `/writer/novels/:novelId`, GET `/writer/novels/:novelId/chapters/:chapterId`; genres tái dùng |
| Tạo/sửa truyện, ảnh bìa, thể loại | [actions](../src/app/Writer/actions.js), [CreateNovelFlow](../src/components/Writer/CreateNovelFlow.jsx), [WriterNovelDetail](../src/components/novel-detail/WriterNovelDetail.jsx) | POST `/writer/novels`, PUT `/writer/novels/:novelId` |
| Xóa truyện | [CardWriter](../src/components/CardWriter/cardwriter.jsx), writer.deleteNovel: confirm, xóa cả dữ liệu liên quan | DELETE `/writer/novels/:novelId` |
| Tạo/sửa chương, lưu nháp/đăng | Writer actions.saveChapterAction, writer.saveChapter; editor chung dùng query novelId/chapterId | POST `/writer/novels/:novelId/chapters`, PUT `/writer/novels/:novelId/chapters/:chapterId` |
| Xóa chương | Writer actions.deleteChapterAction, writer.deleteChapter: xóa con, giữ khoảng trống số chương | DELETE `/writer/novels/:novelId/chapters/:chapterId` |
| Thống kê Writer | [page](../src/app/Writer/statistics/[id]/page.js), writer.getNovelStatistics; dữ liệu DB, read-only | GET `/writer/novels/:novelId/statistics` |
| Library/share ở detail | [NovelActions](../src/components/novel-detail/NovelActions.jsx): Library chỉ useState, Share dùng navigator.share/clipboard | Không chuyển thành ghi bookshelves trong BE04; Share không cần API |
| Tiến độ/đọc tiếp/bookmark/highlight/clippings/settings/TTS | [ReadingPage](../src/components/reader/ReadingPage.jsx), [ResumeReading](../src/components/novel-detail/ResumeReading.jsx): localStorage `novely:v1:*`, speech API browser | Giữ client hiện tại; không thêm API đồng bộ trong BE04 |
| Reaction/comment chương | [ReaderDiscussion](../src/components/reader/ReaderDiscussion.jsx): localStorage theo chương; session thật qua [useDemoSession](../src/lib/useDemoSession.js), không ghi comments/chapter_likes | Chuyển sang module tương tác sau; không coi đây là backend đã có |

Không thấy giao diện lọc nâng cao riêng cho tất cả query REST, CRUD thể loại, series,
lên lịch xuất bản, thu phí VIP hay age verification. `vip`, `upper18` hiện là badge;
không suy ra paywall/quyền đọc từ tên cột. Link chuông `/novel/2` không chứng minh có
notification API. `src/lib/writer-model.mjs`, `writer-statistics.mjs` và dữ liệu demo
`src/data/novels.mjs` không phải nguồn persistence của Writer/Reader hiện tại; một số
component chỉ import `chapterHref` từ file demo. Không áp MAX_NOVELS=100,
MAX_CHAPTERS=500 hoặc đánh lại số chương của model demo lên DB.

[docs/backend.md](backend.md), [reading-page.md](reading-page.md) có mô tả từ giai
đoạn trước: ví dụ đăng nhập mô phỏng/ba chương demo hoặc giới hạn bìa 2MB. Khi khác
source hiện tại, hợp đồng này dùng source: session thật, DB content, bìa **750 KiB**.

## 3. Phân quyền và trạng thái

| Actor | Đọc public | Writer list/create | Quản lý truyện/chương/thống kê |
| --- | --- | --- | --- |
| Guest/session thiếu, sai, hết hạn hoặc user đã xóa | Chỉ novel.published=true và chapter.status=published | 401, không ghi | 401 |
| Reader | Như guest | Được vào Writer và tạo truyện theo source | Chỉ truyện của mình |
| Writer | Không có giá trị DB role `writer`; UI gọi Writer, DB dùng `author` | Không tạo role mới | Ánh xạ sang author |
| Author | Như guest trên public endpoint, không tự thấy draft qua public URL | Danh sách chỉ own, được tạo | Own |
| Admin từ DB | Public endpoint vẫn lọc published | Danh sách chỉ own, tạo truyện author_id=actor | Được dùng ID để quản lý truyện người khác như ownNovel hiện tại; không thêm admin dashboard |

Nguồn: [proxy](../src/proxy.js) chỉ check chữ ký/hạn; page/actions gọi DAL, sau đó
writer.ownNovel kiểm author_id hoặc role admin. Child chapter phải thuộc đúng novel
trên URL, không chỉ tồn tại chapter ID. API trả 403 cho actor không sở hữu với message
`Bạn không có quyền chỉnh sửa truyện này.`; adapter Writer detail chuyển 403/404
thành trang notFound và statistics chuyển thành null như hiện tại. Không trả owner
record trước khi kiểm quyền. Session lỗi DB phải trả lỗi, không giả guest để cho ghi.

- Novel.status=`ongoing|completed` là trạng thái hoàn thành, độc lập `published`.
- Chapter.status=`draft|published`; không có scheduled/hidden/soft-delete chapter trong Writer.
- Tạo novel: published=false. Sau save/delete chapter, service tính lại count_chapter
  từ **chương published**, last_chapter_at=max(published_at khác null), published=count>0.
  Nếu không còn chương published: count=0, last=null, novel ẩn public.
- Save published: giữ published_at cũ nếu có, nếu không dùng now. Save draft: đặt
  published_at=null; publish lại sau draft nhận thời điểm mới. Sửa content chương
  published không tự làm last_chapter_at thành thời điểm sửa.
- **Điểm cần duyệt:** createNovel hiện thử đổi reader → author, không kiểm lỗi update.
  Runtime BE03 không được UPDATE(role). Không được âm thầm bỏ promotion, yêu cầu
  author từ đầu hoặc cấp UPDATE(role) rộng. Xem gate ở mục 10.

## 4. Hợp đồng HTTP đề xuất

### 4.1. Quy tắc chung

Thành công `{data,meta?}`, lỗi `{error:{code,message}}`; giữ kiến trúc Express hiện
có. GET/PUT/DELETE trả 200, POST tạo trả 201; DELETE có `{data:{ok:true}}`, không 204
để adapter hiện tại vẫn nhận JSON. Mutation bắt buộc session DB + Origin allowlist,
không chấp nhận Origin thiếu/null/khác allowlist; CORS không thay check CSRF.
GET public không yêu cầu cookie, không dùng cookie để mở draft. Writer mọi response
`Cache-Control:no-store`; đề xuất public cũng no-store giai đoạn đầu để đơn giản và
không lẫn draft. React cache chỉ request-scoped, không global cache theo actor.

ID ghi/Writer và chapterNumber: đề xuất chuỗi số nguyên dương int32, không nhận
exponent/NaN/float/array hoặc body ghi đè ID route. Public idOrSlug: số ưu tiên ID;
slug `^[a-z0-9-]+$`, slug toàn số vẫn bị phân giải như ID (giới hạn hiện có). Source
cũ có chỗ Number/coerce rộng hơn; adapter UI không gửi các dạng đó. Chặn số tràn
là hardening đề xuất, không biến ID lỗi thành thao tác create như optionalId hiện tại.

Mọi query dùng Prisma/parameter binding; không ghép SQL từ sort/slug/q. Không trả
passwordHash, email/phone/birthday của author, SQL/stack/credential, nội dung provider
error hoặc raw Prisma record. BigInt theo [serializer](../backend/src/shared/http/json.js)
là string thập phân; riêng trường counter raw legacy đang là JSON number cần map
Number chỉ khi safe integer để giữ DTO, không âm thầm mất độ chính xác. Trường đã
format K/M giữ string. Date raw thành ISO8601 UTC, null giữ null.

### 4.2. Public read

| Endpoint | Input | Output/quy tắc |
| --- | --- | --- |
| GET `/genres` | Không body, không paging | `data:Genre[]`, name asc; `{genre_id,name,slug}` |
| GET `/novels` | page,limit,status,genre,q,sort | `data:PublicNovel[]`, meta `{page,limit,total,totalPages}`; exact count sau cùng filters |
| GET `/novels/:idOrSlug` | ID hoặc slug | `data:PublicNovel`; published-only; thiếu/draft →404 `Không tìm thấy truyện` |
| GET `/novels/:idOrSlug/chapters` | ID/slug public novel | `data:ChapterSummary[]`, published-only, chapter_number asc; **không phân trang** để không cắt ChapterList/dropdown/reader navigation hiện có |
| GET `/novels/:idOrSlug/chapters/:chapterNumber` | Số thứ tự, không phải chapter_id | `data:PublicChapter` có nội dung và prev/next; thiếu/draft →404 `Không tìm thấy chương` |
| GET `/catalog/home` | Không nhận actor/cá nhân hóa/filter mới | `data:HomeSection[]`, giữ thuật toán pool/section dưới đây |
| GET `/catalog/novels/:idOrSlug` | ID/slug public novel | `data:NovelDetail`, gồm rating summary và ChapterSummary UI; endpoint thêm để không mở API trả mọi review cho trang chi tiết |

Hai `/catalog/*` là API tổng hợp **đề xuất** để chuyển `catalog.js` mà không đưa
logic DB hoặc credentials về Next. Không thêm endpoint reader riêng: adapter
getReaderData ghép NovelDetail và PublicChapter rồi dùng presenter hiện có.

Pagination hiện tại của [http.js](../src/server/http.js): parseInt(base10), page
mặc định 1/clamp ít nhất 1, limit mặc định 20/clamp 1..100; 0/không parse được dùng
fallback qua `||`. Giữ hành vi này để tương thích; đề xuất chặn offset không phải
safe integer bằng 400. Range cũ inclusive `[from,to]`, tương đương skip/take; quá
trang trả [], total vẫn đúng. Không tự đổi sang cursor.

- `status` rỗng bỏ qua, khác ongoing/completed →400 BAD_REQUEST,
  `status phải là: ongoing, completed`.
- `genre` là slug một thể loại; query lọc quan hệ novel_genres/genres, không substring.
  Không tồn tại →[]; list select inner hiện chỉ trả genre phù hợp khi lọc. **Giữ
  shape này** ở PublicNovel/Card của trang genre, không vô tình trả toàn bộ tags
  trong truy vấn đã filter. Detail không filter vẫn trả mọi genre.
- q trim; thay từng `%`, `_`, `,`, `(`, `)` thành khoảng trắng rồi title ILIKE `%q%`.
  Không bỏ dấu tiếng Việt, không tìm description/author. Query toàn ký tự bị thay
  vẫn là query khoảng trắng như source. UI search cắt100; REST cũ chưa giới hạn độ
  dài q riêng. Đề xuất giới hạn q sau trim100 cho REST mới cần review, không gọi
  đó là validation đã tồn tại.
- Sort whitelist latest=last_chapter_at DESC NULLS LAST, newest=created_at DESC,
  popular=count_like DESC, title=title ASC; sort lạ fallback latest. **popular là
  likes, không phải views**. Đề xuất thêm novel_id ASC làm tie-breaker ổn định;
  thứ tự khi hòa trước đây chưa được đảm bảo. Không thêm random/fulltext/search engine.
- Genre page giữ decodeURIComponent/trim, match slug hoặc tên lower theo locale vi;
  không tìm thấy trả `{genre:null,novels:[]}` ở adapter, không 404 UI.

Home: query tối đa **300** novels published theo last_chapter_at DESC NULLS LAST,
mỗi section tối đa **15**; xếp hạng chỉ trong pool này, không tuyên bố global rank.

| key/title | Thuật toán giữ nguyên |
| --- | --- |
| trending / Trending | interact_novel.view giảm dần, thiếu thống kê dùng0 |
| for-you / For you | shuffle seeded theo floor(Date.now()/864e5), không cá nhân hóa |
| top-rated / Top rated | trung bình reviews.rating giảm dần, hòa theo số reviews giảm dần; không review dùng0 |
| most-followed / Most Followed | COUNT bookshelves theo novel giảm dần, không phải follows tác giả |
| mood / Mood Discovery | một genre trong pool chọn bằng daily seeded shuffle(seed+7), lấy tối đa15 novel có genre đó |
| latest / Newly updated | last_chapter_at giảm dần; thiếu ngày tương đương0 |
| surprise / Surprise | daily seeded shuffle(seed+13) |

Giữ thứ tự section và seeded LCG trong catalog.js (1664525,1013904223,mod2^32).
Home vẫn trả section rỗng; Home component tự ẩn, carousel dùng5 card đầu trending,
ảnh `/CardStorys1.jpg`…`5.jpg`. Không thêm recommendation engine/materialized view/RPC.

### 4.3. DTO phải giữ

| DTO | Trường chính xác và normalization |
| --- | --- |
| PublicNovel (REST legacy) | `novel_id,title,slug,description,cover_url,status,vip,upper18,count_chapter,count_like,last_chapter_at,created_at,updated_at,author,genres,interact_novel`; author=`{user_id,username,profile:{avatar} hoặc null}`, genres=`[{genre_id,name,slug}]`, interact_novel=`{view}` hoặc null; dùng select và explicit mapping snake_case như [novels.js](../src/server/services/novels.js) |
| ChapterSummary (REST) | `chapter_id,chapter_number,title,word_count,count_view,count_like,count_comment,published_at`; không content, không draft |
| PublicChapter (REST) | ChapterSummary + `content,paragraphs:string[],novel:{novel_id,title,slug},prev_chapter,next_chapter`; prev/next là số chương published gần nhất nhỏ/lớn hơn, null ở đầu/cuối, không giả định số liên tục |
| Card | `id=slug,title,description:??"",likes=formatCount(view),hearts=formatCount(count_like),genres:names.join(", "),coverImage:cover_url||"/CardStory.jpg",badges:{full:status===completed,age18:upper18,vip}`; `likes` cạnh icon mắt là views, không đổi tên/ý nghĩa |
| HomeSection | `{key,title,items:Card[]}` |
| NovelDetail | `id=slug,title,author=username||"",authorId=user_id||null,description:??"",coverImage:fallback,tags:genreNames[],status,rating,reviewCount,views,likes,chapters:UIChapterSummary[]`; rating=null khi không review, còn lại round trung bình1 chữ số; counters formatted |
| UIChapterSummary | `{number,title,date,isNew}`; title bỏ tiền tố `/^Chương\s+\d+\s*:\s*/i`, date vi-VN DD/MM/YYYY Asia/Ho_Chi_Minh hoặc "" khi null; isNew đúng biểu thức current time − publishedAt <3 ngày, không tự đổi thành rule khác |
| ReaderData (adapter, không API mới) | `{novel:NovelDetail,chapter:{...UIChapterSummary,paragraphs:[{id:"p1",text},...]}}`; content split `/\n\s*\n/`, trim đoạn/bỏ rỗng; ID theo vị trí, không UUID |
| WriterNovelCard | `{id,slug,href,img,title,status,published,publish_date,views,likes,comments,current_chapters,chapters:[{id,number,title,status}]}`; href public nếu published, ngược lại `/Writer/novels/:id`; publish_date thực tế là updated_at ISO, comments=sum count_comment của mọi chapter, current_chapters=count_chapter; views/likes raw, chapter list number asc |
| WriterNovelDetail | `{id,slug,title,description,coverImage,status,published,genreIds:number[],genres:string[],chapters:[{id,number,title,status,date,wordCount}]}`; date=formatDate(published_at), description null→"", fallback cover như trên |
| WriterChapter | `{id,number,title,status,content}`; nội dung thiếu theo legacy read fallback "" |

FormatCount giữ K/M một chữ số thập phân, bỏ `.0`; default0. DB content không trim
khi đọc/sync/backfill. Chỉ **input save** trim theo Zod trước lưu. Ngày null là ""
trong UI, raw published_at vẫn null. Không đọc passwordHash để làm author DTO.
Giữ paragraph IDs/slug/chapterNumber để không phá bookmark/trích dẫn local hiện có;
đổi title có thể đổi slug và mất liên kết local theo slug như giới hạn source hiện tại,
không tự thêm bảng alias/redirect migration.

### 4.4. Writer read và statistics

| Endpoint | Output/giới hạn |
| --- | --- |
| GET `/writer/novels` | `data:WriterNovelCard[]`, actor.id, updated_at DESC, không page/filter mới; chapters kể cả draft, sort number ASC |
| GET `/writer/novels/:novelId` | `data:WriterNovelDetail`, own/admin, mọi chương |
| GET `/writer/novels/:novelId/chapters/:chapterId` | `data:WriterChapter`, own/admin và đúng cặp novel/chapter |
| GET `/writer/novels/:novelId/statistics` | `data:WriterStatistics`, own/admin; không date-range/paging tùy ý |

WriterStatistics giữ [getNovelStatistics](../src/server/services/writer.js):
`{title,img,readers,views,chapters,daily:{dates,readers,votes,comments},
chapterEngagement:{chapters,reads,votes,comments},demographics:{age,gender}}`.
readers=COUNT reading_progress rows của novel, views=interact_novel.view hoặc0,
chapters=count_chapter. Bảy ngày UTC đến hôm nay (label DD/MM), daily.readers thực
tế là interact_novel_day.count_view, votes=count_like, thiếu ngày dùng0. Chọn **30
chương published đầu theo chapter_number**, không phải30 mới nhất; chapterEngagement
votes dùng legacy chapters.count_like. Daily comments đếm deleted_at IS NULL của
chính tập30 chương, created_at >= ngày đầu; source không có upper bound nhưng map
output chỉ7 ngày. Không âm thầm đổi thành toàn bộ chương hoặc unique reader metrics.

Demographics dùng under_eighteen/eighteen_to_thirty_five/over_thirty_five/age_unknown
và male/female/gender_other: nhóm >0, tỷ lệ % một chữ số thập phân, total0→[];
giữ nhãn source. Không query birthday/gender riêng tư từng reader để tính lại.
Không tự tạo interact_novel thiếu hoặc cập nhật thống kê khi GET.

### 4.5. Writer mutation

| Endpoint | Input whitelist | data thành công |
| --- | --- | --- |
| POST `/writer/novels` | multipart title,description,status tùy chọn, nhiều field `genre`, đúng1 `cover` bắt buộc | `{ok:true,novelId,message:"Đã tạo truyện. Hãy thêm chương đầu tiên."}` |
| PUT `/writer/novels/:novelId` | multipart như create, cover tùy chọn; **full metadata update**, không PATCH | `{ok:true,novelId,message:"Đã cập nhật thông tin truyện."}` |
| DELETE `/writer/novels/:novelId` | Không body nghiệp vụ | `{ok:true}` |
| POST `/writer/novels/:novelId/chapters` | JSON `{title,content,intent:"draft"|"publish"}` | `{ok:true,chapterId,updated:false,message}` |
| PUT `/writer/novels/:novelId/chapters/:chapterId` | JSON như create | `{ok:true,chapterId,updated:true,message}` |
| DELETE `/writer/novels/:novelId/chapters/:chapterId` | Không body nghiệp vụ | `{ok:true}` |

Không nhận author_id/novel_id/chapter_id từ body để đổi sở hữu/quan hệ; không nhận
slug, counters, timestamps, published, vip, upper18, role, cover_url/object key.
Novel metadata save không trực tiếp publish/unpublish. Adapter map hidden ID của
FormData sang route; không forward chúng thành quyền. Reject field lạ/duplicate
scalar là hardening đề xuất, field `genre` là repeated hợp lệ.

Validation giữ [Writer actions](../src/app/Writer/actions.js):

| Field | Rule/message |
| --- | --- |
| title novel | trim, 1..120; `Vui lòng nhập tiêu đề truyện.` / `Tiêu đề truyện tối đa 120 ký tự.` |
| description | trim, 1..3000; `Vui lòng nhập phần giới thiệu truyện.` / `Giới thiệu tối đa 3.000 ký tự.` |
| status | ongoing/completed, thiếu hoặc rỗng ở adapter→ongoing như source |
| genre | số nguyên dương, array1..10; `Vui lòng chọn ít nhất một thể loại.` / `Chọn tối đa 10 thể loại.`; ID thiếu trong DB→400 BAD_GENRE `Thể loại không hợp lệ.` |
| title chapter | trim,1..150; `Vui lòng nhập tên chương.` / `Tên chương tối đa 150 ký tự.` |
| content chapter | trim,1..50000; `Vui lòng nhập nội dung chương.` / `Nội dung chương tối đa 50.000 ký tự.`; draft cũng không cho rỗng |
| cover | PNG/JPEG/WebP magic bytes, tối đa750*1024 bytes; thiếu create: `Vui lòng chọn ảnh bìa PNG, JPG hoặc WebP (tối đa 750 KB).`; vượt: `Ảnh không được lớn hơn 750 KB.`; sai file: `Chỉ hỗ trợ ảnh PNG, JPG hoặc WebP.` |

Zod JS `.length` ở source tính UTF-16 code units, không byte/grapheme; giữ khi port.
genre trùng hiện có thể lỗi unique; đề xuất từ chối rõ BAD_GENRE trước transaction,
không nhân bản liên kết. Intent source mọi giá trị khác draft thành publish; API
đề xuất chỉ enum draft/publish, thiếu mặc định publish để giữ form cũ. Adapter luôn
gửi enum rõ. Không có endpoint publish riêng/auto-save/empty draft.

Messages chương: create publish `Đã đăng chương. Bạn có thể viết chương tiếp theo.`,
create draft `Đã lưu bản nháp. Bạn có thể viết chương tiếp theo.`, update publish
`Đã cập nhật chương.`, update draft `Đã lưu bản nháp.`. Missing novelId tại adapter
giữ `Thiếu truyện cần thêm chương.`; read editor giữ message missing chapter/novel
hiện có ở page. Error action vẫn `{error:string}`, không đưa envelope HTTP vào UI.

Giới hạn request **đề xuất**: multipart cover tổng3MiB như Server Actions hiện tại,
bounded native parser sau Auth/Origin; không reuse giới hạn avatar2MiB cho bìa.
Chapter JSON tối đa512KiB để nhận50000 UTF-16 units tiếng Việt/ký tự đa byte;
100KB global của [app.js](../backend/src/app.js) hiện có sẽ từ chối trước Zod.
Chỉ thay parser cho các route chapter khi triển khai, không nới global/Auth.
Không thêm dependency parser/image hoặc nhận file bằng URL từ client.

### 4.6. Lỗi đề xuất và tương thích

| HTTP/code | Trường hợp/message |
| --- | --- |
| 400 BAD_REQUEST | ID/query/intent sai; `Slug không hợp lệ` với slug sai như source |
| 400 INVALID_JSON | JSON hỏng; giữ parser error contract Express hiện tại |
| 400 VALIDATION_ERROR | Zod first issue, giữ các message tiếng Việt trên |
| 400 BAD_GENRE / BAD_FILE / FILE_TOO_LARGE | Genre/file validation như trên |
| 401 UNAUTHORIZED | `Bạn cần đăng nhập để thực hiện thao tác này.` |
| 403 ORIGIN_DENIED / FORBIDDEN | Origin dùng BE03; ownership dùng message source |
| 404 NOT_FOUND | `Không tìm thấy truyện` / `Không tìm thấy chương`, không dấu chấm, theo cả public và Writer service hiện tại; message riêng của editor page giữ ở adapter |
| 409 UNIQUE_CONSTRAINT | Slug/chapter_number unique race còn lại; không đổi thành request thành công hoặc lặp create |
| 409 FOREIGN_KEY_CONSTRAINT | Bị ràng buộc dữ liệu chưa xử lý; rollback, không xóa rộng để ép PASS |
| 409 WRITE_CONFLICT (mới) | Transaction đã xác định abort vì deadlock/serialization sau retry hữu hạn hoặc chọn không retry; UI yêu cầu tải lại |
| 413 / 415 | Payload quá lớn / content type không hỗ trợ theo error middleware; không lộ parser/provider detail |
| 422 CHECK_CONSTRAINT / INVALID_DATA | CHECK, null/width/range DB bị vi phạm; giữ mapper Foundation, không biến thành commit thành công |
| 503 DATABASE_UNAVAILABLE / STORAGE_UNAVAILABLE | Tái dùng lỗi dependency BE03; thiếu cấu hình fail closed |
| 502 UPLOAD_FAILED | Real Storage adapter theo BE03; giữ message `Không tải được ảnh lên, vui lòng thử lại.` (legacy dùng500) |
| 503 COMMIT_OUTCOME_UNKNOWN | Chưa rõ commit, không thông báo chắc rollback; tải lại để đối soát, không retry mutation |
| 500 INTERNAL_ERROR | Không lộ SQL/stack; action generic chưa phân loại vẫn `Không thể lưu lúc này, vui lòng thử lại.` |

Tên lỗi mới ở bảng là đề xuất, chưa có handler Novel/Chapter. Tái dùng
[database error mapper](../backend/src/shared/errors/database-error.js), không viết
parser message PostgreSQL hoặc hiển thị raw lỗi dev như Supabase helper cũ.

## 5. Schema chuyển tiếp, đồng bộ và transaction

### 5.1. Quan hệ và nguồn dữ liệu

| Bảng | Quan hệ/vai trò trong BE04 |
| --- | --- |
| novels | author_id→users; slug unique; metadata, published, counters |
| chapters | novel_id→novels; unique(novel_id,chapter_number); canonical content mới, metadata/counters; không model count_like nhưng physical vẫn có |
| chapter_contents | PK/FK chapter_id, legacy text; Reader/Writer Next còn đọc/ghi; không bỏ bảng |
| genres / novel_genres | M:N, composite PK novel_id+genre_id; chỉ chọn thể loại, không CRUD genres |
| users / profiles | Author public projection + actor DB role; không trả PII; promotion reader→author là gate riêng |
| chapter_likes / comments | Like/comment counter nguồn legacy; xóa child đúng phạm vi chapter; comments có thêm composite parent cùng chương nhưng giữ FK cũ |
| novel_likes | count_like nguồn trigger, child khi xóa novel |
| bookshelves / reviews | Home most-followed/rating; child khi xóa novel; không API ghi Library/review mới |
| reading_progress | Thống kê reader count; xóa chapter chỉ null chapter_id, giữ row; xóa novel xóa row |
| interact_novel / interact_novel_day | Read counters/demographics/daily, xóa theo novel khi cần; không tự ghi view |
| follows / 5 bảng forum_* | Không dùng làm popular/most-followed novel; không CRUD trong BE04 |

Đừng suy ra hành vi FK live chỉ từ Prisma: schema chuyển tiếp giữ DDL legacy,
comments còn FK parent cũ; model không diễn tả hết. Dùng migration, compatibility
và audit DDL đã nghiệm thu làm baseline. Snapshot PG17 Staging lưu từ BE03.5b cho
thấy14 trigger và các counter functions legacy; đây là **bằng chứng lịch sử**, không
phải audit cloud mới trong BE04.1.

### 5.2. Hai chiều content (không thay trigger)

Nguồn chuẩn: [expand SQL](../database/migrations/20261125_01_expand_legacy.sql),
[compatibility SQL](../database/tests/be02_4-compatibility.sql),
[Writer retry tests](../tests/writer-service.test.mjs) và
[retry helper](../src/server/retry-deadlock.mjs).

- `trg_novely_legacy_content_sync` AFTER INSERT/DELETE/UPDATE OF chapter_id,content
  trên chapter_contents gọi **novely_sync_legacy_content**: insert/update copy text
  sang chapters.content nếu byte UTF8 khác; delete hoặc đổi key xóa content chapter
  cũ thành ''. Không tự tái tạo row legacy vừa xóa.
- `trg_novely_chapter_content_sync` AFTER INSERT/UPDATE OF content trên chapters
  gọi **novely_sync_chapter_content**: upsert chapter_contents với byte-check.
  Guard `pg_trigger_depth()>1` chỉ nằm trong hàm chiều chapters→legacy, không đặt
  guard toàn cục vào cả hai chiều. INSERT chapter với content='' bỏ qua để Writer
  legacy metadata-first/plain INSERT contents không bị duplicate. UPDATE byte
  không đổi bỏ qua. Hai hàm SECURITY INVOKER, search_path=pg_catalog, table-qualified.
- `trg_chapters_updated` BEFORE UPDATE OF
  novel_id,published_at,chapter_number,word_count,status,title,content dùng
  set_updated_at; content-only làm timestamp đổi. Không thêm trigger timestamp thứ2.
- Prisma Express đề xuất **ghi chapters.content một lần** cùng metadata, để trigger
  đồng bộ legacy. Không dual-write lại chapter_contents ở application. Nội dung tạo
  hợp lệ không rỗng nên trigger tạo legacy row. Reader Express đọc canonical content;
  raw legacy count_like đọc riêng; đối chiếu byte/row existence trước enablement.
- SQL metadata-first rồi contents trong Next cũ vẫn được hỗ trợ. Runtime mới cần
  ACL/RLS cho thao tác của invoker trigger, không chỉ GRANT trên chapters. Mất quyền
  hoặc policy không đạt phải rollback cả statement/transaction, không fallback admin.

### 5.3. Counter, delete và deadlock

Legacy `trg_comments_count`, `trg_chapter_likes_count`, `trg_novel_likes_count`,
`trg_follows_count` giữ nguyên. Comments xét deleted_at; delete/update trừ cũ, insert/
update cộng mới, dùng GREATEST khi trừ. Không port nhầm counter function của schema
đích vào transition. `recalc_counters()` là công cụ đối soát, **không** gọi mỗi API.
count_chapter/last_chapter_at/published vẫn do Writer refresh, không có trigger tổng
hợp chương thay service. word_count=input.trim().split(/\s+/).length.

Writer hiện nhiều PostgREST request: novel insert rồi genres rồi promotion; chapter
metadata rồi content rồi refresh; delete children rồi parent; **không atomic toàn
workflow**. Một số compensation/role update không kiểm lỗi. Đây là hạn chế cần sửa
trong Express, không mô tả source cũ là có transaction toàn vẹn.

**Đề xuất transaction service, không thay DB:**

1. Verify session/actor, validation ngoài transaction; upload cover có kiểm soát
   ngoài DB. Trong transaction đọc lại quyền/ownership và setActorContext.
2. Khóa novel trước, khóa chapter theo chapter_id tăng dần trong cùng luồng Writer;
   tạo chapter phải khóa novel rồi mới MAX(chapter_number)+1 trên **mọi status**.
   Không nhận số chương client, không renumber sau delete. Refresh counter trong
   cùng transaction sau write/delete; DB rollback bao gồm trigger sync/counter.
3. Create/update novel: metadata + thay tập novel_genres atomic; promotion chỉ khi
   có phương án được duyệt. Slugify theo source: đ/Đ→d, NFD/bỏ combining marks,
   lowercase/nonalnum→'-', trim cạnh, slice80, rỗng→truyen. Check base rồi -2,-3;
   đổi slug chỉ khi title thay đổi. Unique DB là chốt cuối, race không được âm thầm
   retry toàn request có upload hoặc kết quả chưa rõ.
4. Delete chapter giữ child-first: comments → chapter_likes → null reading_progress.
   chapter_id → chapter_contents → chapters → refresh novel. Không xóa progress row
   của user, không sửa novel_id. Comments replies phải xóa đúng cả tập con theo
   chapter, không lệ thuộc thứ tự tùy ý của từng row khi FK legacy còn giữ.
5. Delete novel lấy đúng chapter IDs, làm bước4 cho cả tập (không cần refresh parent
   sẽ xóa); sau đó reading_progress,novel_genres,novel_likes,bookshelves,reviews,
   interact_novel,interact_novel_day, cuối cùng novels. Một transaction, không xóa
   follows/user/profile/forum hoặc rows novel khác. Counter triggers vẫn có quyền
   nhìn/update parent cho đến khi parent bị xóa.

Source retryDeadlockedQuery chỉ retry **một PostgREST write đã xác nhận 40P01** tối
đa2 lần sau lần đầu, delay25/50ms+jitter0..24ms, tạo lại query. Không retry network,
timeout, unique hoặc toàn bộ Save/Delete. Với Prisma interactive transaction,
40P01 abort transaction: **không bắt rồi chạy tiếp statement trên transaction đã
abort**. Đề xuất trả409 trước; chỉ thêm retry toàn transaction hữu hạn khi chứng
minh abort chắc chắn và callback chỉ chứa DB deterministic, upload ngoài vòng retry.
P2034 không tự chứng minh mọi lỗi là deadlock; kiểm mã SQLSTATE/cause có cấu trúc.
Không retry khi callback đã xong nhưng acknowledgement COMMIT mất. Không retry BFF
POST/PUT/DELETE. Có thể còn deadlock với Writer legacy khóa child trước parent;
không tuyên bố khóa novel Express loại hết deadlock nếu hai writer cùng hoạt động.

### 5.4. Cover lifecycle

[storage.js](../src/server/storage.js) hiện upload bucket covers, key actor/UUID,
upsert=false; removeImage chỉ tìm substring URL nên **không bê nguyên cơ chế xóa**.
Tái dùng thiết kế native fetch/server-only/fail-closed của
[Supabase avatar adapter](../backend/src/modules/users/supabase-avatar-storage.js),
tham số hóa bucket/limit có whitelist hoặc adapter covers hẹp, không đổi bảo vệ avatar.

- Pin project origin/env; canonical public URL, covers, actor int32, UUID v4 và
  png/jpg/webp; magic bytes, không tin MIME/path client; không theo redirect provider.
- Upload mới trước transaction; DB chắc rollback mới dọn ảnh vừa tạo; chưa rõ commit
  giữ ảnh, trả lỗi đối soát. Provider upload timeout có thể để orphan: không tự đoán
  là chưa upload hoặc xóa object chưa xác định.
- Commit thành công mới xem xét xóa ảnh cũ; cập nhật cover đồng thời phải lock và
  đọc ảnh cũ trong transaction, không dùng snapshot stale. Không xóa seed/external URL.
- Admin sửa truyện người khác: cover mới thuộc actor upload; ảnh cũ có thể thuộc
  author/actor trước, không suy ra quyền xóa từ URL hoặc bỏ actor check. Mặc định
  hoãn cleanup nếu không chứng minh sở hữu và không còn reference.
- Next Writer cũ có thể tiếp tục giữ URL cũ khi update metadata, gây restore lại
  reference sau cleanup. Giống gate avatar BE03: **không bật old-cover deletion
  trước khi phối hợp mọi writer**, không xóa ảnh để test PASS. Không thêm worker/queue
  dọn orphan trong đồ án này; ghi nhận đối soát ngoài luồng khi cần.
- Staging activation mới tạo avatars, **chưa covers**. Bucket covers/public-read,
  cap750KiB và MIME restrictions, không anonymous write cần proposal/review riêng;
  không dùng bucket avatars hoặc Storage Production để lách blocker.

## 6. Quyền runtime cần đề xuất trước triển khai cloud

Đây là **phạm vi yêu cầu**, không phải SQL GRANT đã được duyệt. Không GRANT ALL,
BYPASSRLS, ownership, role membership quản trị, schema CREATE hay DDL. Actor GUC
do backend tin cậy đặt sau session DB; không expose SQL credential/GUC cho browser.

| Nhóm API | SELECT cột cần thiết | Ghi/quyền phụ thuộc cần review |
| --- | --- | --- |
| Genres/public raw/detail | genres(genre_id,name,slug); novel_genres(novel_id,genre_id); novels các cột PublicNovel + author_id; users(user_id,username), profiles(user_id,avatar); interact_novel(novel_id,view) | Không ghi; không cần email/hash/PII của author |
| Home/detail rating | Phạm vi public trên + reviews(novel_id,rating); bookshelves(novel_id) để COUNT, không cần user_id | Không ghi; không trả danh sách người bookmark/review |
| Chapter read | chapters(chapter_id,novel_id,chapter_number,title,word_count,count_view,count_like,count_comment,published_at,status,content) và novel ownership/public fields | Không ghi; chapter_contents SELECT(chapter_id,content) chỉ cho đối chiếu/legacy compatibility khi thật sự cần |
| Writer list/detail/editor | novels(author_id + metadata/counters/timestamps dùng DTO), genres/novel_genres, chapters metadata/status/content/counters; interact_novel(novel_id,view) | Khóa novel cần SELECT và ít nhất UPDATE privilege hợp lệ + UPDATE RLS phù hợp, không tự cấp table UPDATE toàn cột |
| Create/update novel | Như trên, thêm users(user_id,role) cho actor | INSERT novels(author_id,title,slug,description,status,cover_url); UPDATE novels(title,slug,description,status,cover_url,updated_at); INSERT novel_genres(novel_id,genre_id), DELETE novel_genres giới hạn own/admin; role promotion **chưa được giải quyết bằng quyền sẵn có** |
| Chapter create/update/refresh | Chương thuộc novel + published_at các chương để aggregate | INSERT chapters(novel_id,chapter_number,title,content,word_count,status,published_at); UPDATE chapters(title,content,word_count,status,published_at,updated_at); UPDATE novels(count_chapter,last_chapter_at,published,updated_at); trigger cần SELECT/INSERT/UPDATE chapter_contents(chapter_id,content) và UPDATE chapters(content) theo đúng quan hệ |
| Delete chapter | IDs/quan hệ, parent/child comments, progress relation; không cần đọc text comments hoặc hồ sơ reader | DELETE comments,chapter_likes,chapter_contents,chapters **chỉ descendants novel own/admin**; UPDATE reading_progress(chapter_id); invoker triggers cần UPDATE chapters(count_comment,count_like,content) trong phạm vi liên quan; refresh novels như trên |
| Delete novel | ID/ownership và novel_id các bảng con | DELETE novels + novel_genres,novel_likes,bookshelves,reviews,reading_progress,interact_novel,interact_novel_day đúng novel; chapter subtree như trên; novel_likes trigger cần UPDATE novels(count_like) |
| Writer statistics | novels(novel_id,author_id,title,cover_url,count_chapter); chapters(chapter_id,novel_id,chapter_number,status,count_view,count_like,count_comment); interact_novel các counter demographics + novel_id/view; interact_novel_day(novel_id,day,count_view,count_like); reading_progress(novel_id) count; comments(chapter_id,created_at,deleted_at) | Không ghi/không SELECT birthday/gender cá nhân; query raw aggregate có thể giảm số cột cần đọc |

Column list trên là query budget; chốt grants thực thi theo explicit Prisma select /
RETURNING thực tế, không dựa default select-all. Giữ users hash privilege BE03 cho
login, không tái sử dụng nó làm author projection. Trigger ghi updated_at có thể gán
NEW; không vì vậy cấp quyền client chỉnh mọi timestamp. IDENTITY không tự suy ra
cần USAGE/UPDATE tất cả sequence; thử role hạn chế PG17, chỉ xin đúng quyền thực sự
thiếu nếu có. Không cấp gọi recalc_counters hay function quản trị để sửa dữ liệu.

**RLS dự kiến cần review:** đọc published ở public service; runtime chung có thể
đọc draft để phục vụ Writer như novels SELECT policy BE03 hiện tại, nên không tuyên
bố DB tự phân biệt HTTP guest khi chỉ dùng cùng LOGIN. Giới hạn UPDATE/INSERT/DELETE
theo actor own hoặc admin **đọc role DB**, WITH CHECK giữ nguyên author_id/novel_id
và giá trị derived; không cho client sửa counter trực tiếp chỉ vì invoker cần UPDATE.
Chapter_contents policy bám chapter→novel; counter-trigger path chỉ trong trigger
đã fingerprint, không mở `USING(true)` cho write. Policy xóa child cần cho tác giả
xóa dữ liệu của reader **chỉ dưới novel của mình**, khác với quyền tự quản lý
comment/like/review của reader ở module sau. Kiểm tra RLS SELECT/UPDATE cùng nhau
cho row lock, policy truy vấn parent trong trigger/cascade và tránh policy đệ quy.

BE03 Staging hiện có đúng11 policies, SELECT novels/reviews với column list hẹp,
chưa chapter/genre/statistics/Writer write. `verify-auth-staging.js` kiểm **exact**
ACL/policy/function fingerprints, nên grant thêm mà không có manifest được duyệt
sẽ fail admission. Cần proposal delta + verifier/mode theo review; không nới gate
toàn cục/không thay Production Foundation `verify-supabase.js` (read-only genres).
Giữ PUBLIC/membership audit, search_path pg_catalog,public,pg_temp, TLS client
verify-full/CA; pg_stat_ssl qua Session Pooler không thay kiểm TLS client.

## 7. Phương án tích hợp giữ UI hiện tại

1. Triển khai Express trước với signatures/DTO trên, kiểm Local synthetic bằng role
   hạn chế. Không sửa component, layout, CSS, URL hay routing để thuận backend.
2. Đợt tích hợp cần duyệt riêng các adapter server:
   `src/server/services/novels.js`, `chapters.js`, `genres.js`, `catalog.js`,
   `writer.js`, `src/app/Writer/actions.js`. Giữ tên export/arguments/return để các
   page hiện có không phải sửa; wrappers `src/app/api/novels/**`, genres có thể giữ
   nguyên nếu service trả đúng DTO. Chưa sửa bất kỳ file này trong BE04.1.
3. Reuse hoặc mở helper [backend-auth-user.js](../src/server/backend-auth-user.js)
   thành transport server-only dùng chung khi được duyệt; giữ allowlist Staging,
   Origin, chỉ forward novely_session, no-store, redirect:error và **không retry**.
   Không lấy URL backend từ user input hoặc server key gửi cho Express qua request.
4. Catalog adapter giữ search/genre limits và presenters, getNovelDetail404→null,
   getReaderData400/404→null, page notFound/metadata như trước. Public reads không
   forward cookie. Writer reads/actions forward session đã xác minh; backend vẫn
   tự kiểm quyền. Không đổi cookie/TTL/redirect/session của BE03.
5. Writer actions giữ response message/ok/id/updated, redirect ở component,
   revalidatePath(`/Writer`,layout), `/`, `/novels/[id]` page. Source hiện chưa
   invalidate riêng chapter path; kiểm reader reload sau edit, chỉ bổ sung targeted
   invalidation khi cần và được duyệt, không thay UI/cache policy toàn site.
6. Staging integration phải chứng minh Next/Express/DB/Storage cùng ref trước ghi.
   Env ngoài Git riêng, credential runtime không admin; không đọc env Production
   để browser test. Vercel deployment verification vẫn pending theo BE02.4, không
   Resume hoặc đổi trạng thái bằng kết quả Local/Staging.

## 8. Chia task BE04.2 trở đi (đề xuất để review)

| Task | Phạm vi/gate | Kiểm thử đúng phạm vi khi triển khai |
| --- | --- | --- |
| BE04.2 — Public catalog | genres, novels list/raw, Home và detail aggregate; mapper DTO; chưa Writer | Published-only, search wildcard, paging/filter/sort/tie, ratings/bookshelf count, seed không phải personalized, null dates/stats, DTO/PII/DB error |
| BE04.3 — Chapter & Writer Read | Public chapter list/content/navigation + Writer list/detail/editor/statistics; không ghi | Draft privacy, owner/admin/invalid session, ID vs slug/number vs ID, gaps, timezone/paragraphs, 30-chapter/7-day metrics, legacy count_like |
| BE04.4 — Novel write & covers | Atomic metadata/genres/create/update; promotion + covers design được duyệt trước mở create | Validation, duplicate slug/genre, owner/admin, rollback, upload fail/cleanup/unknown commit/concurrent cover; Local adapter HTTP giả |
| BE04.5 — Chapter write & delete | Draft/publish/save/delete chapter, delete novel subtree, atomic content/counter refresh | UTF8 sync hai chiều, timestamp, counters đúng1 lần, MAX+1 concurrency, deadlock abort, unknown commit không retry, FK failure rollback, chỉ xóa descendants |
| BE04.6 — Quyền & Staging enablement | Gom delta ACL/RLS/covers/admission có review; audit baseline, apply/rollback chỉ sau cho phép riêng | Runtime LOGIN PG17/TLS, permitted/denied columns/rows/locks/trigger, không postgres/BYPASSRLS; fixture cleanup và không đổi role khác |
| BE04.7 — Browser integration & nghiệm thu | Duyệt adapter scope mục7, tích hợp Reader/Writer trên Staging, giữ UI | Relevant DTO/regression/build/browser, Auth/session không hỏng, public/draft/cover/edit/delete; cleanup fixtures/objects do test tạo |

Local write triển khai không cần đợi quyền cloud; Staging write phải đợi BE04.6
được duyệt. Không chạy lại Foundation hoặc cả BE03 để nghiệm thu BE04; chỉ regression
chạm shared Auth/parser/transaction/storage/transport. Không thêm runner, dependency,
queue, search engine hoặc migration. Mỗi task chỉ mở theo yêu cầu tiếp theo.

## 9. Phụ thuộc BE05/BE06 — tránh triển khai trùng

Không tìm thấy roadmap trong repo gán chắc BE05 và BE06 cho module nào; không tự
đặt tên hai giai đoạn. Các phần sau bàn giao cho hợp đồng BE05/BE06 tương ứng sau
khi xác nhận phạm vi; **không** đưa vào endpoint CRUD Novel/Chapter:

| Nhóm phụ thuộc | Source/dữ liệu hiện có | Ranh giới BE04 |
| --- | --- | --- |
| Library, reading history/progress/account sync | [library page](../src/app/library/page.js) có defaults/localStorage; reader tiến độ/đọc tiếp local; bookshelves/reading_progress trong DB | Chỉ đọc COUNT cho Home/statistics và cleanup khi xóa parent; không API add/remove library/progress mới |
| Novel/chapter likes, comments/replies/soft-delete, review CRUD | ReaderDiscussion local + session thật; chapter_likes/comments/novel_likes/reviews DB, trigger counter legacy | Đọc ratings/counters, xóa children thuộc novel khi xóa; không tạo toggle-like/comment/review endpoints |
| Bookmarks, highlights, annotations/clippings | Local paragraph ID + quote matching, không có bảng tương ứng trong21 bảng | Giữ content/paragraph mapping; không thêm schema sync, inline comments hoặc import local data |
| Analytics/view tracking/demographics | interact_novel/day và counter hiện có; thiếu một statistics row đã được BE02.4 giữ nguyên | GET chỉ đọc, không tự tăng views/create missing rows/chuyển count_view thành unique readers |
| Forum/moderation/notifications | Forum UI có references tới demo novels, 5 bảng Forum; chuông là link placeholder | Không CRUD Forum hoặc tạo role/admin moderation; contract forum sẽ chọn cách tham chiếu novel thật |
| Series/VIP/payment/age gate/recommendation | Series explicitly unsupported, vip/upper18 badges, For you shuffle | Chưa có nghiệp vụ được duyệt; không tự đưa vào BE05/BE06 hoặc BE04 |

Xóa parent ở BE04 phải phối hợp FK/counter của module sau nhưng không tạo API
nghiệp vụ trùng. Không dùng follows của BE03 thay bookshelves để đo most-followed.

## 10. Các quyết định cần review và điều kiện bắt đầu

1. **Reader → author:** giữ quyền reader được tạo theo source, nhưng cần cơ chế
   promotion hẹp reader→author chỉ sau tạo novel thành công và atomic. Đề xuất
   review riêng controlled DB operation/policy có kiểm soát nếu cần; không coi
   user service hiện có hoặc GRANT UPDATE(role) là đủ an toàn. Nếu chọn không tự
   promotion thì đó là thay đổi nghiệp vụ phải được người dùng đồng ý. Writer
   create chưa được enable cloud trước khi chốt; public/read không bị blocker này.
2. **Runtime delta:** review cột/RLS/trigger write-path, delete descendants và row
   locks mục6; không áp dụng SQL vào Production/Staging trong task phân tích.
   Phải đối chiếu fingerprint/FK/ACL mới trước bất kỳ apply tương lai; snapshot
   lịch sử không chứng minh baseline cloud hôm nay không đổi.
3. **Storage covers:** cần proposal bucket/config và cleanup policy như mục5.4;
   Staging avatars hiện tại không phải quyền covers. Không cần credential mới để
   viết contract; thiếu quyền/config sẽ báo đúng khi bước enablement được yêu cầu.
4. **Review API mới/hardening:** hai catalog aggregate routes; ID strict int32,
   q cap100 đề xuất, genre duplicate rejection, intent enum, request caps, tie-breaker
   và lỗi mới ở mục4. Đây là đề xuất review, không tự gọi là source contract cũ.
5. **Task numbering:** thứ tự BE04.2–BE04.7 là đề xuất; cần xác nhận phân công
   BE05/BE06 trước khi gán module phụ thuộc vào số task cụ thể. Không cần suy đoán
   thêm nghiệp vụ để triển khai phần read đã rõ.

Đầu ra lượt này chỉ `docs/be04-1-novel-chapter-contract.md`. Chưa chạy API/test mới,
chưa thay Frontend/backend/schema/grants/env, chưa ghi cloud, bật Vercel hoặc Git
commit/push. Kiểm tra hoàn tất là rà lại dẫn chứng source, link tài liệu và Git diff.

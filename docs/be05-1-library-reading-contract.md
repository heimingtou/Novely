# BE05.1 — Hợp đồng đề xuất Library & Reading

Ngày 29/11/2026; branch `feature/library-reading`. **Chỉ khảo sát và đặc tả để
review**, chưa có API BE05 được triển khai hoặc quyền cloud được duyệt. Working
tree đầu lượt chỉ có `Microsoft/` untracked. Không đọc env/credential, kết nối DB,
chạy server/test/build, sửa code, schema hoặc grants trong lượt này.

## 1. Cơ sở và giới hạn

Đã đọc [AGENTS](../AGENTS.md), nguồn Foundation trong [backend.md](backend.md),
[final build](backend-final-build-verification.md), [migration Production](be02-4-production-acceptance.md),
[BE02.5](be02-5-supabase-integration.md), các báo cáo BE03.2–BE03.5b và
[BE04 Local](be04-2-to-5-novel-chapter-acceptance.md),
[Staging activation](be04-6-novel-chapter-staging-acceptance.md),
[browser/fix genre](be04-7-novel-chapter-browser-acceptance.md).
Repo không có báo cáo riêng tên BE01; không suy diễn một kết quả nghiệm thu thiếu
artifact. Tài liệu backend.md mô tả giai đoạn Supabase cũ, không thay kiến trúc
Express/Prisma đã nghiệm thu. BE04 browser PASS nhưng full-src lint Library còn
blocker; deployment Vercel pending không phải bằng chứng deployment PASS.

Tái sử dụng [routes](../backend/src/routes.js), Auth cookie `novely_session`/jose,
DB session user, [transaction](../backend/src/database/transaction.js),
[actor context](../backend/src/database/actor-context.js), middleware Origin,
error handler, [transport BFF](../src/server/backend-auth-user.js). JavaScript,
Express, Prisma chuyển tiếp; không thêm dependency hoặc hệ thống đồng bộ mới.
Không dùng JWT role/userId từ body làm authority. Không triển khai BE06 ở đây.

## 2. Ma trận hiện trạng

| Chức năng | Source / nguồn thật | Nhận định |
| --- | --- | --- |
| Library hai tab history/bookmarks, search title/author, xóa từng mục/xóa history | [library/page.js](../src/app/library/page.js): `novely_reading_history`, `novely_bookmarks` | Client localStorage riêng; không API, không session guard. Có 3 history/2 bookshelf demo, không phải account DB |
| Khôi phục dữ liệu Library | DEFAULT_READING_HISTORY/DEFAULT_BOOKMARKS và handleRestoreDefault | Reload khi key thiếu **hoặc array rỗng** lại seed demo; xóa hết không bền. Parse lỗi fallback demo. Date demo tạo ở module load |
| Add/remove Library ở detail | [NovelActions](../src/components/novel-detail/NovelActions.jsx) | Chỉ useState, reload mất; không ghi cả hai key Library ở trên. Share là browser API, không thuộc persistence BE05 |
| Phân loại đọc | Không có control thực tế ở Library | Schema có trạng thái; API/filter là đề xuất mới, chưa mặc nhiên thêm UI tabs |
| Reader position/đọc tiếp | [ReadingPage](../src/components/reader/ReadingPage.jsx), [ResumeReading](../src/components/novel-detail/ResumeReading.jsx) | localStorage `novely:v1:<slug>:last-position` và `:chapter:<number>:position`; độc lập history demo |
| Đo vị trí | ReadingPage measure/save | `{chapterNumber,paragraphId,fraction,percent}`; fraction 0–1 trong paragraph, percent 0–100 **của chương**, làm tròn theo số paragraph. Debounce local 250ms; flush scroll/pagehide/visibility/unmount |
| Bookmark đoạn | `:chapter:<number>:bookmarks`, [reader-model](../src/lib/reader-model.mjs) | Array paragraph IDs p1/p2; khác hoàn toàn bookshelf lưu truyện |
| Highlight/note/clippings | `:chapter:<number>:annotations`, [ReaderClippings](../src/components/reader/ReaderClippings.jsx), ReaderNotebook | Cùng annotations; quote/start/end/note. Không bảng persistence. Clear clipping cũng clear highlight, không phải xóa bookshelf |
| Settings, font/theme/TTS | `novely:v1:settings`, ReaderSettings/ReaderSpeech | Settings toàn browser; font/width/lineHeight/theme/brightness/progress có normalize. Speech browser, không API |
| Đồng bộ các tab | [useLocalStorageState](../src/lib/useLocalStorageState.js), [useReaderStorage](../src/components/reader/useReaderStorage.js) | useSyncExternalStore, storage/custom event, hydration snapshot, memory fallback khi Storage lỗi. Chỉ cùng origin/browser, không đa thiết bị |
| Auth giữa tab | [SessionProvider](../src/components/auth/SessionProvider.jsx), [useDemoSession](../src/lib/useDemoSession.js) | Phiên thật, BroadcastChannel refresh layout; **không** namespace/xóa Reader keys khi đổi account |
| Guest/account switch | proxy chỉ bảo vệ `/Writer`; Library/reader keys không chứa user ID | Guest đọc public và lưu local được. Hai account trên browser có thể thấy chung tiến độ/annotations hiện nay; chưa có migration/consent |
| Xóa/đổi chương, đổi slug | Reader model validate + BE04 Writer cleanup | Position chương đã mất trả null; annotations có nội dung chỉ giữ quote còn khớp, chưa tải nội dung thì giữ cấu trúc. Keys theo slug/number có thể mồ côi khi đổi slug/xóa chương; không quét xóa toàn localStorage |
| API Library | [bookshelf.repository](../backend/src/modules/library/bookshelf.repository.js) | Repository tham khảo find/create/updateStatus/remove; chưa router/service. Không được coi là API đã hoạt động |

Library hiện dẫn `/novel/<id>` (route thể loại), khác canonical detail `/novels/<slug>`;
“Đọc tiếp” của Library demo cũng chưa dẫn reader. Reader Resume dùng đúng chapterHref.
Đây là lỗi nối dữ liệu cần review frontend integration, không tự sửa trong BE05.1.
ReaderDiscussion comments/reactions dùng localStorage dù session thật: dành BE06,
không gộp vào Library sync.

## 3. Schema chuyển tiếp là nguồn chuẩn

[Prisma transition](../backend/prisma/transition/schema.prisma),
[migration](../database/migrations/20261125_01_expand_legacy.sql),
[migration notes](../database/migrations/README.md) ưu tiên hơn schema.sql đích.

- bookshelves PK `(user_id,novel_id)`, FK user/novel cascade; saved_at,
  updated_at timestamptz. `reading_status` **nullable, không default** trong schema
  chuyển tiếp. NULL là unknown, không suy từ saved_at/progress. Enum CHECK:
  `plan_to_read|reading|completed|dropped`. Không coalesce NULL thành plan_to_read.
  Repository hiện create mặc định plan_to_read là lựa chọn ứng dụng, không DB default;
  updateStatus hiện chưa cập nhật updatedAt, cần điều chỉnh khi triển khai.
- reading_progress PK `(user_id,novel_id)`: một vị trí gần nhất/truyện, không phải
  log mọi lượt đọc hoặc mọi chương. `progress_percent` REAL trong **[0,1]**,
  `scroll_position` integer pixel dọc >=0 (int32), chapter_id nullable,
  last_read_at timestamptz. Không dùng fraction trong paragraph làm progress toàn chương.
- Composite FK `(chapter_id,novel_id)` bảo đảm cùng truyện; delete chapter chỉ
  SET NULL chapter_id, giữ novel_id/progress/scroll. Delete user/novel cascade hai
  bảng. Prisma SetNull không diễn tả danh sách cột: không generate DDL từ relation.
- Không bảng bookmark đoạn/highlight/clipping/settings/device/version/tombstone;
  không nhét JSON vào reading_status, profiles.bio hoặc scroll_position.
- Chưa chốt nghiệp vụ phần trăm toàn truyện: không lấy chapter number/count để
  suy “đã hoàn thành”. UI Library demo progress toàn truyện không phải dữ liệu đo thật.

## 4. API đề xuất để review

Prefix `/api/v1`; tất cả route sau cần session hợp lệ, actor từ DB, no-store,
`Vary: Cookie` khi có response cache trung gian, không cache chéo account. JSON
strict whitelist; mutations checked Origin như BE03/04, không retry tự động.
Guest nhận401, frontend dẫn `/auth?next=...` khi thao tác lưu/sync; reader public
vẫn dùng API BE04 không forward cookie.

| Method/path | Input và hành vi | Output |
| --- | --- | --- |
| GET `/library/bookshelves` | page=1, limit=20 max100, q trim <=100, readingStatus=enum hoặc `unknown` cho NULL; mặc định tất cả. order updated_at desc, novel_id desc | data LibrarySavedItem[], meta page/limit/total/totalPages |
| GET `/library/bookshelves/:novelId` | strict positive int32 | data `{saved:false,item:null}` hoặc `{saved:true,item}`; không tự insert |
| PUT `/library/bookshelves/:novelId` | `{readingStatus?:enum|null}`; idempotent save. Create omitted=>plan_to_read **đề xuất**; update omitted giữ giá trị hiện có, explicit null=>unknown | data LibrarySavedItem; 200, giữ savedAt khi đã có |
| PATCH `/library/bookshelves/:novelId` | `{readingStatus:enum|null}` bắt buộc, không tự tạo nếu chưa lưu | data LibrarySavedItem;404 nếu chưa có |
| DELETE `/library/bookshelves/:novelId` | không body, idempotent | data `{ok:true}`; không xóa tiến độ |
| GET `/reading/history` | page/limit/q như trên, order last_read_at desc, novel_id desc | data HistoryItem[], meta |
| GET `/reading/progress/:novelId` | không update lastReadAt khi đọc | data ProgressDTO hoặc null |
| PUT `/reading/progress/:novelId` | `{chapterId:int|null,progress:number,scrollPosition:int,expectedVersion:string|null}`; cả bốn bắt buộc, không coercion | data ProgressDTO sau commit |
| DELETE `/reading/progress/:novelId` | `{expectedVersion:string}` để chống xóa nhầm vị trí mới | data `{ok:true}`; absent=>200, bản hiện tại khác=>409 |
| DELETE `/reading/history` | clear-all sau xác nhận, không body | data `{ok:true,deletedCount}`; xóa history/progress actor, không bookshelf/annotations/settings |

Chưa thêm toggle save: PUT/DELETE diễn tả trạng thái đích, tránh replay đảo trạng
thái như follow-toggle. Không cần endpoint import hàng loạt trong checkpoint đầu.

DTO chuẩn đề xuất (không phải DTO hiện đã nghiệm thu):

- NovelSummary `{novelId,slug,title,author:{id,username},coverUrl,genres:[{id,name,slug}],publishedChapterCount,detailHref}`;
  whitelist public fields, fallback cover hiện có; không password/email/private profile.
- LibrarySavedItem `{novel:NovelSummary,readingStatus:enum|null,savedAt,updatedAt}`;
  dates ISO UTC; NULL giữ nguyên. Không lẫn với Reader bookmarks.
- ProgressDTO `{novelId,chapterId:number|null,chapterNumber:number|null,progress:0..1,
  scrollPosition:0..2147483647,lastReadAt,version,canResume,resumeHref:string|null}`.
  version opaque server token, không phải user-supplied timestamp điều khiển clock.
  chapterNumber chỉ suy từ chapterId thật, không dùng như FK.
- HistoryItem `{novel:NovelSummary,position:ProgressDTO}`. API không giả metadata
  từ localStorage; không có row thì list rỗng. Adapter mới chịu mapping view Library
  và thêm href, không ép novel.id vừa là numeric ID vừa là slug.
- Progress là của chương đang trỏ tới; UI có thể hiển thị `round(progress*100)`
  kèm nhãn rõ. Việc đổi nhãn từ phần trăm demo toàn truyện cần duyệt UI; không báo
  một con số toàn truyện giả để giữ hình thức cũ.

Validation: IDs positive int32, không negative fixture/0/exponent/dot segment;
progress finite 0<=x<=1, reject NaN/Infinity/string và >1 thay vì âm thầm clamp.
scroll integer nonnegative int32. chapterId nonnull phải thuộc novel và published;
novel published cho Library/Reading, kể cả actor author/admin không đọc draft bằng
đường cá nhân này. chapterId null chấp nhận `{progress:0,scrollPosition:0}` khi ghi
mới/reset; row legacy null vẫn đọc nguyên percent/scroll nhưng canResume=false.
Không nhận paragraphId, note, settings, actorId, role, client lastReadAt hoặc counter.

Errors `{error:{code,message}}`: 400 VALIDATION_ERROR (`Tiến độ đọc phải từ 0 đến 1.`,
`Vị trí cuộn phải là số nguyên không âm.`, `Trạng thái đọc không hợp lệ.`);
401 UNAUTHORIZED;403 ORIGIN_DENIED;404 NOT_FOUND cho novel/chapter unavailable hoặc
chapter không thuộc novel (không leak draft);409 PROGRESS_CONFLICT (`Tiến độ đã
thay đổi trên phiên khác. Hãy tải lại trước khi lưu.`);503 DATABASE_UNAVAILABLE,
COMMIT_OUTCOME_UNKNOWN với thông báo tải lại trạng thái, không tự replay. Ownership
không có tham số target user: không có admin bypass để đọc Library người khác.
Constraint errors map theo code/constraint, không dump SQL hoặc credential.

## 5. Transaction, stale writes và dữ liệu bị xóa

Trong transaction đặt actor context LOCAL; kiểm tra session DB, novel published,
chapter membership/publication; khóa nhất quán parent novel rồi progress để phối
hợp Writer delete/unpublish. Không làm network trong transaction. Compound PK,
unique handling cho concurrent save; CRUD bookshelf giữ savedAt, chỉ thay updatedAt
khi trạng thái đổi. Dùng timestamp server, không clock do client gửi.

Tiến độ **không** lấy MAX: người đọc có quyền quay về chương/vị trí trước. Lựa chọn
đề xuất là compare-and-set expectedVersion. GET trả token chính xác từ DB;
UPDATE/DELETE so điều kiện trong transaction; create yêu cầu expectedVersion=null
và hàng chưa tồn tại. Conflict trả409 + yêu cầu GET lại, không tự đè theo client clock.
last_read_at có thể dùng làm token mà không thêm schema, nhưng PG microseconds
không được round qua JavaScript Date milliseconds. Repository phải round-trip
text/opaque token ở độ chính xác DB, update timestamp tăng nghiêm ngặt dưới lock;
nếu không chứng minh được thì dừng checkpoint, không tuyên bố đã giải quyết concurrency.

Client mỗi novel chỉ một request đang chạy, coalesce lần đo tiếp theo; debounce
network khoảng1s thay vì mỗi scroll/250ms, không autosave trước khi restore xong,
không ghi0 chỉ do font/layout chưa sẵn. Abort/đánh generation khi route/account đổi;
capture actor generation khi gửi, bỏ response cũ. Tabẩn flush chỉ best-effort:
không hứa pagehide async thành công, không thêm unauthenticated beacon endpoint.
Conflict/unknown outcome giữ bản local, đọc lại server và cho người dùng quyết
định tiếp tục; không retry mutation mù.

Delete chapter => row có chapterId null, canResume=false; giữ dữ liệu DB còn lại,
gợi ý chọn chương published/đọc từ đầu, không tự nhận một chương khác là vị trí cũ.
Novel unpublish => ẩn item khỏi list/không trả metadata private, giữ row để hồi phục
khi public lại; lưu mới404. Novel/user bị xóa => cascade; API absent an toàn.
Xóa progress/history không bỏ lưu truyện, và ngược lại.

Clear history hủy queue local trên thiết bị thực hiện. Schema không có tombstone
hoặc account epoch: không thể bảo đảm chặn mọi delayed **first insert** từ thiết
bị offline sau clear. Version nonnull cũ không được tái tạo row đã xóa; không cho
client tự đổi thành null rồi replay. Giới hạn cross-device clear cần ghi rõ khi
review; chưa thêm schema để hứa một bảo đảm không thực hiện được.

## 6. LocalStorage và đồng bộ thiết bị

Đề xuất chốt: DB chỉ sync bookshelf/status và latest reading position. Bookmark,
annotations/clippings/settings tiếp tục local, không sync cloud trong BE05 nếu
chưa duyệt schema. Không gắn nhãn “đồng bộ mọi dữ liệu” trên UI.

1. Không tự import DEFAULT_* hoặc các key `novely_reading_history/novely_bookmarks`:
   không có provenance, IDs1/2/3 có thể trùng truyện thật. Không xem chúng là account
   đã sở hữu. Không DELETE key cũ khi login. Import là thao tác opt-in sau preview,
   resolve metadata bằng API published và lựa chọn rõ account đích; đề xuất hoãn
   UI import checkpoint riêng thay vì bulk import âm thầm.
2. Giữ nguyên key v1 chưa có owner như kho legacy, không sao chép vào mọi account.
   Đề xuất namespace local mới guest hoặc `user:<id>`, dùng novelId ổn định, không
   slug; cần mapping chapterNumber -> chapterId do server xác nhận. Guest không
   ghi cloud. Login/logout đổi namespace và hủy queue, không xóa local của account khác.
3. Reader v1 percent/100 map progress chương, **không** map fraction hoặc demo
   Library progress. Đo absolute scroll pixel thật khi đang đọc; không suy pixel
   từ fraction/percent của key cũ. Import vị trí chưa đủ pixel cần xác nhận resume
   rồi đo mới, không ghi0 đè bản server đang có.
4. Server row tồn tại ưu tiên hiển thị sau restore. Không tự import local cũ đè row;
   local/server lệch nhau cần người dùng chọn, apply CAS. Giữ backup key nguồn và
   migration marker theo account/item chỉ sau success xác định; không xóa khi503.
5. Local settings hiện dùng chung thiết bị; đề xuất vẫn device preference. Việc
   chuyển settings/annotations sang namespace account là thay hành vi quyền riêng
   tư cần review, không tự sao chép nội dung guest sang user. Normalize hiện có giữ
   quote để tránh highlight nhầm sau sửa chương; không xóa mồ côi toàn bộ browser.
6. Đa thiết bị chỉ dùng GET/refresh + CAS cho DB fields; không WebSocket/queue,
   không realtime guarantee. Offset pixel khác font/viewport có thể lệch: clamp
   theo layout, fallback đầu chương, giữ paragraph/fraction local chính xác hơn
   trên thiết bị hiện tại; schema chưa lưu anchor xuyên thiết bị.

## 7. Quyền runtime và admission delta — gate bắt buộc

Chỉ là phạm vi dự kiến, **không phải SQL được phép apply**. Baseline từ
[staging-novel-plan](../backend/src/database/staging-novel-plan.json),
[read proposal](../database/proposals/be04-6-novel-read-access.sql),
[write proposal](../database/proposals/be04-6-novel-write-access.sql).

| Bảng | Union rights cần cho BE05 | Delta so với baseline nguồn |
| --- | --- | --- |
| bookshelves | SELECT user_id,novel_id,saved_at,reading_status,updated_at; INSERT user_id,novel_id,reading_status; UPDATE reading_status,updated_at; DELETE own | Hiện SELECT novel_id và DELETE descendant cho Writer; cần các SELECT còn lại và INSERT/UPDATE |
| reading_progress | SELECT user_id,novel_id,chapter_id,progress_percent,scroll_position,last_read_at; INSERT user_id,novel_id,chapter_id,progress_percent,scroll_position,last_read_at; UPDATE chapter_id,progress_percent,scroll_position,last_read_at; DELETE own | Hiện SELECT novel_id/chapter_id, UPDATE chapter_id, DELETE descendant; cần phần còn lại |
| novels/chapters/users/genres/novel_genres | projections metadata public, chapter membership và session user đã có | Ưu tiên tái sử dụng; không thêm content/PII/role UPDATE; không sequence grants chỉ vì identity |

**Không thể chỉ ADD own policies rồi coi đã an toàn.** BE04 `be04_read USING(true)`
trên hai bảng làm permissive SELECT policies OR với nhau; mở SELECT private columns
sẽ cho cùng runtime role đọc cross-user ở DB. `be04_progress_null` cho Writer update
row độc giả và check chapter_id null cũng không thể được dùng để cấp UPDATE các
cột percent/scroll mới an toàn: RLS theo row, không theo từng lệnh/cột.

Phương án cần review trước cloud: own-only SELECT/INSERT/UPDATE/DELETE cho personal
data (`user_id=actor context`), kiểm published và chapter membership ở service/RLS;
giữ narrowly scoped Writer descendant DELETE đúng nghiệp vụ xóa novel. Thay thế
read policy rộng và Writer UPDATE-null path, không cộng permissive policy cho PASS.
Writer có thể bỏ explicit UPDATE reading_progress và dựa FK SET NULL(chapter_id)
đã có, **chỉ sau kiểm chứng Local actual FK/trigger behavior trên role hạn chế**.

Home Most Followed cần count bookshelf toàn novel; Writer statistics cần count
readers toàn novel ([novels.repository](../backend/src/modules/novels/novels.repository.js),
[writer.repository](../backend/src/modules/novels/writer.repository.js)). Tighten SELECT
sẽ làm count sai nếu không đổi đường aggregate. Đề xuất hai phép aggregate hẹp
không trả user/position, có thể function SECURITY DEFINER được review riêng
(owner/search_path/qualified queries/fingerprint/EXECUTE ACL, Writer count kiểm
actor ownership, không nhận arbitrary actor). Đây là thay đổi DB/backend cần duyệt,
không phải tự mở schema nghiệp vụ hoặc cho runtime đọc bảng riêng tư rộng.
Nếu nhóm không duyệt phương án aggregate, phải chốt tradeoff trusted server role
với own filtering ở service và **ghi rõ không có RLS isolation cho SELECT**, hoặc
hoãn activation. Không tự chọn cấp rộng chỉ để tránh sửa aggregate.

Admission mới dự kiến `supabase-library-staging`, kế thừa đúng BE04 baseline,
pin Staging ref/host/TLS/role/PG17. Manifest union exact grants/policies/function
fingerprints sau thiết kế trên; chưa thể chốt số policies/ACL rows khi chưa review.
Không nới verifier Novel/Auth hoặc Production. Audit ACL/PUBLIC/membership/default
ACL, restore inverse chính xác, role LOGIN thật sau commit grants, rollback
enablement khi fail. Giữ secret ngoài Git; không dùng postgres làm app runtime.

## 8. Frontend và lint: phạm vi cần xin duyệt trước tích hợp

Chỉ sửa server adapter sẽ không nối được Library vì các client component đang
không gọi backend. Tối thiểu dự kiến, chưa được sửa trong lượt này:

- Library page: thay data source bằng server-owned data/client controller nhỏ,
  dùng DTO mới, remove demo auto-seed cho authenticated DB view, canonical detail
  và reader href. Giữ bố cục/CSS/tabs/search; guest giữ local view có nhãn rõ.
  Empty DB không được tự tạo truyện demo. Đây là thay hành vi demo cần review.
- NovelActions: nhận novel ID + initial saved state, gọi BFF save/remove qua
  Server Action, pending/error và login redirect; không optimistic success trước
  commit. Share không đổi.
- ReadingPage/ResumeReading + server pages detail/reader: truyền ID numeric và
  snapshot cá nhân riêng, nối GET/save progress; không forward cookie vào public
  BE04 requests. Backend/BFF Library service/action mới và transport hiện có.
- useReaderStorage/local namespace helper, ReaderClippings nếu duyệt tách account:
  thay keys nhất quán, không đổi highlight algorithm/UI hoặc Forum storage chung
  ngoài chủ đích. SessionProvider ưu tiên dùng API useSession hiện có, tránh sửa
  provider; không sửa ReaderDiscussion/likes/comments/reviews trong BE05.

**Lint tối thiểu, checkpoint độc lập:** page.js:109 setHistoryList trong mount effect.
Đề xuất dùng useSyncExternalStore pattern đang có ở useLocalStorageState: snapshot
SSR ổn định, đọc sau hydration, normalize arrays, event write trong handler; tách
khởi tạo demo idempotent khỏi React state effect. Giữ tabs/search/theme/render và
fallback hiện tại cho checkpoint lint độc lập, kể cả mảng rỗng reload demo nếu
chưa duyệt đổi hành vi. Không dùng lazy initializer đọc window gây hydration lệch,
không disable lint hay setTimeout chỉ để né rule. Import Library vào store mới
không tự thay shared Forum helper. Khi BE05 DB integration được duyệt, chủ động
loại demo seeding cho authenticated data là checkpoint khác, không gọi đó là
“sửa lint không đổi hành vi”. Theme observer có thể cần cùng external-store
pattern nếu lint phát hiện syncTheme setState; hai warning img không phải lỗi109,
không đổi image/layout ngoài phạm vi được duyệt. Test SSR/hydration, empty/malformed/
blocked Storage, restore/remove/search/theme, screenshot giữ UI rồi lint/build.

## 9. Checkpoints và gate review

| Checkpoint đề xuất | Phạm vi | Gate kiểm thử |
| --- | --- | --- |
| BE05.2 Library APIs Local | repository/service/router bookshelf, null status, own context, DTO/paging/filter/idempotent save/remove | NULL legacy, default explicit, duplicate/concurrent save, ownership/guest/CSRF/mass assignment, unavailable novel, rollback/no password selection |
| BE05.3 Reading APIs Local | history/progress, CAS/token precision, delete/clear semantics | 0/1/NaN/Infinity/scroll bounds, cross-novel/draft chapter, null legacy, stale same/different device, backward reading, initial-create race, deleted chapter/novel, unknown commit/no replay |
| BE05.4 Permission proposal + Local isolation | own RLS, narrow aggregates, Writer FK-null cleanup compatibility, separate admission manifest | independent LOGIN non-superuser/no BYPASSRLS; allowed/denied columns/rows, actor pool leak, BE04 counts/delete preserving other novel; explain every privilege delta |
| BE05.5 Staging activation | chỉ sau approve SQL/grants/functions/admission + inverse plan | TLS/baseline/catalog/ACL/RLS/fingerprints, real runtime, controlled rollback, exact synthetic cleanup; không ghi Production |
| BE05.6 Browser integration | review component/adapter phạm vi trước sửa; lint patch có thể tách trước | guest/login/account switch, namespace consent/no silent import, saved tab/history/resume, DB empty, two sessions/devices CAS, reload/edit/deletion/viewport, BE03–04 scoped regression; build/lint |

Không chạy lại toàn Foundation/BE04 activation không liên quan. Mỗi checkpoint
lưu acceptance PASS/FAIL và cleanup receipts ignored; dữ liệu manual được giữ.
Không công bố sync bookmark/highlight/settings khi chỉ sync hai bảng.

Các quyết định cần review: API/DTO và status default mới; guest/import opt-in và
nhãn progress chương; CAS và giới hạn clear cross-device; private RLS/aggregate
phương án; scope frontend/lint độc lập. Chưa có blocker credential cho đặc tả.
Chỉ khi activation được duyệt mới cần credential Staging đã xác minh, không cần
cung cấp password/key qua chat. Không triển khai likes/comments/reviews BE06,
không tự tăng view, shelf save không phải novel like, reading_status completed
không tự đổi Novel.status hoặc tạo review.

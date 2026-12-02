# PC02.2 — Production Runtime Preparation

Ngày 02/12/2026. **Local implementation PASS; Production activation NOT READY.**
BFF deployment readiness: **PENDING_HOSTING_SELECTION**, theo xác nhận của người
dùng. Không tự tạo hosting, dùng domain giả, deploy hoặc thay Vercel.

Baseline: branch `integration/backend-be01-be06`, HEAD
`2a3d3ad` (PC02.1 closeout), tracked tree ban đầu clean; `Microsoft/` giữ nguyên.
PC01, PC02.1 và BE01–BE06 evidence được tái sử dụng. D01–D08 đã duyệt hướng thiết
kế và accepted historical provenance limitations không phải approval activation.
Không kết nối audit/SQL/Storage Production hoặc Staging, không xuất credentials hoặc
đổi env thật, không repair legacy data, commit/push/merge trong PC02.2.
Public CA fixture là chứng chỉ công khai, không phải credential/private key.

## 1. Điều tra source: statistics và views

Đã đối chiếu [BE03 contract](be03-1-auth-user-contract.md),
[BE04 contract](be04-1-novel-chapter-contract.md),
[BE05 contract](be05-1-library-reading-contract.md),
[BE06 contract](be06-1-social-interaction-contract.md), PC01/PC02.1 và source:

| Evidence source | Kết luận và giới hạn |
| --- | --- |
| `origin/main:src/server/services/writer.js` (Git object Local), `createNovel` | Legacy Writer insert novels/novel_genres, không tạo interact_novel. Source có thể tạo truyện chưa có statistics, không chứng minh lineage hai Production rows |
| `database/proposals/be04-6-novel-write-access.sql`, `writer-write.repository.js` | `novely_be04_create_novel` chỉ INSERT novel và promote reader→author atomically; không khởi tạo statistics |
| `database/proposals/be06-social-access.sql`, `novely_be06_view` | Khi có accepted view: lock novel, kiểm published, chapter.count_view+1, upsert lifetime.view và UTC day.count_view cùng transaction; missing statistics chỉ được tạo lúc này |
| `writer-read.service.js`, `writer.repository.js`, presenters | Thiếu statistics được trình bày views/demographics=0; không tự backfill. `daily.readers` là view events, không phải unique readers |
| schema/migration/triggers đã review | Không có FK từ novels bắt buộc tồn tại statistics, không có trigger khởi tạo row hoặc invariant sum(daily)=lifetime. Trigger likes/comments/follows không tăng view; review count/average tính từ reviews |

Local restricted LOGIN xác minh: tạo novel thành công và **0 statistics rows**;
sau chapter published + first view có statistics.view=1. Bốn views đồng thời tiếp
theo đều HTTP200, lifetime/chapter/daily đều=5. Đây là evidence cho source hiện
tại, không giải thích được hai novel Production theo từng record.

**Rủi ro phải điều tra trước cutover:** nếu novel thiếu statistics đã có chapter
views hoặc daily history, `INSERT ... view=1` ở view đầu tiên không thể suy ra số
lifetime đã mất. Không sửa workflow hoặc repair dữ liệu trong lượt này. Điều tra
hai rows, chronology so với BE02.4 và liệu chapter/daily counters đã khác 0 là
gate bắt buộc. `missing_statistics=2` được bảo toàn, không ép thành 0 để PASS.

Lifetime>daily ở 51/60 rows và daily series dừng 22/11 có thể phản ánh coverage
lịch sử khác nhau, nhưng source không chứng minh retention job/semantics cũ.
Không coi là corruption đã xác nhận, không SUM/recalc bù dữ liệu. Likes/day mới
đếm new inserts và không giảm khi unlike, đúng BE06; không gọi đó là net likes.

Đề nghị **approval READ ONLY riêng ở lượt sau** cho
[`pc02-2-statistics-readonly.sql`](../database/checks/pc02-2-statistics-readonly.sql):
narrow missing-novel IDs/timestamps/status + chapter aggregates, lifetime/daily
coverage aggregates, BEGIN READ ONLY/15s/UTC/ROLLBACK, target interlock. Không
query tên/email/password/content. Output phải ở receipt ngoài Git. File **chưa
được thực thi trên cloud**; không cần người dùng tự chạy Terminal.
Ba SELECTs đã qua EXPLAIN (không ANALYZE) trong transaction READ ONLY của database
Local được guard; không trả row data. Đây chỉ là compile evidence, không phải
evidence Production. Sau cleanup, Local `novely_runtime_prod` không còn tồn tại.

## 2. SQL Production-specific và inverse

Artifacts:

- [`pc02-production-access.sql`](../database/proposals/pc02-production-access.sql)
- [`pc02-production-recovery.sql`](../database/proposals/pc02-production-recovery.sql)
- [`production-policies.json`](../backend/src/database/production-policies.json)

Role mới `novely_runtime_prod`, NOLOGIN ở proposal, NOINHERIT/NOSUPERUSER/
NOCREATEDB/NOCREATEROLE/NOREPLICATION/NOBYPASSRLS, không ownership/membership.
LOGIN/password là bước được phê duyệt riêng sau candidate audit; không có password
trong SQL. Giữ `novely_backend` read-only và grants/settings/password hiện có.

| Surface | Production baseline PC02.1 | Candidate đề xuất |
| --- | ---: | ---: |
| Tables / business columns | 21, có description nullable TEXT | Giữ nguyên |
| Policies | 1 Foundation | **45 = 1 giữ nguyên + 44 chỉ role mới** |
| Public functions | 8 invoker legacy | **15 = 8 giữ nguyên + 7 definers BE04–06** |
| New runtime column privilege rows | 0 | **156**, exact union BE03–BE06 |
| New runtime table DELETE | 0 | **13** |
| New runtime sequence / schema CREATE rights | 0 | **0** |
| Existing platform event triggers | 6 | Giữ nguyên, không copy Staging ensure_rls |

Không trực tiếp INSERT novels, UPDATE users.role, counter views/interactions,
Forum hoặc SELECT genres.description cho new role. Counter update columns cần
legacy invoker triggers vẫn giữ chính xác RLS/trigger-depth contracts đã review.
Bookshelves/reading_progress có own-only SELECT/DML, không cộng vào broad policy.
Promotion, aggregates và bốn Social workflows giữ **exact source bodies**; owner
postgres, pinned search_path, qualified queries, no client actor/role parameter,
direct/effective EXECUTE chỉ owner/runtime theo reviewed platform distinction.

SQL chỉ tạo net-new role/grants/policies/functions, không DROP policy cũ,
ALTER business schema/trigger/default ACL hoặc REVOKE quyền cũ. Default EXECUTE
chỉ bị loại trên bảy functions vừa tạo. Baseline có sáu invoker functions reachable
qua PUBLIC; không tự revoke chúng. Raw definition/effective ACL/trust phải được
review, và quyền runtime vẫn bị column/RLS constraints; đây không phải blanket
approval gọi legacy helpers như recalc_counters trong ứng dụng.

Proposal bị chặn bởi target/version/interlock, baseline counts/shape và token
`__REVIEWED_PRESERVED_SECURITY_SHA256__` chưa có baseline độc lập. Không đổi token
bằng hash mới thu live để ép gate. Candidate postconditions có counts và các
denials cơ bản; full exact audit trước COMMIT vẫn bắt buộc. File không COMMIT.

Recovery chỉ gỡ 44 policies, bảy functions và exact column/table/schema/database
grants/settings của role mới rồi DROP ROLE, không CASCADE/DROP OWNED/broad REVOKE.
Source test đã thực thi inverse trong disposable Local DB và đối chiếu preserved
baseline metadata. Credentials admin không được đưa vào runtime env.

## 3. Profile, strict admission và pool

Profile riêng **`supabase-social-production`** pin immutable target:
project `sctbtzvlzrhrhqveceln`, Session Pooler
`aws-0-ap-southeast-2.pooler.supabase.com:5432`, database postgres, role
`novely_runtime_prod`, username có đúng project suffix, PG17.12, CA SHA-256/expiry,
rejectUnauthorized + servername. Không URL sslmode/options override hoặc direct/
transaction Pooler fallback. Foundation/Local/Staging guards không bị nới.

[`production-plan.json`](../backend/src/database/production-plan.json) là
**candidate, pending independent review**, không phải auto-generated trusted live
baseline. Column candidate được dựng từ metadata Local: ba genre columns cũ +
nullable description đúng source, old-column projection khớp Staging hash.
Core source fingerprints từ contracts cũ được giữ; không chấp nhận hash live.
`platformEventTriggers` và `preservedSecuritySha256` vẫn NULL vì PC02.1 không có
raw independently traceable inventory đủ để điền chính xác trong lượt offline.

`verify-production.js` kiểm identity/TLS/session settings, exact table/column/
table-level/effective rights, sequence denial, 15 function bodies/owners,
45 policy expressions, catalog hashes, sáu event bindings/definitions, promotion
arguments/ACL, aggregates và unchanged Social privilege/trust predicate. Trust
bao gồm PUBLIC, runtime, application-facing roles, INHERIT/SET ROLE/ADMIN OPTION.
Preserved-security SQL pin old roles/memberships/settings/ACL/defaults/functions/
policy/platform events; chỉ loại đúng 44 policy-table pairs/bảy signatures và
new runtime grantee. Không loại rộng theo prefix hoặc overload name.
Production guard còn từ chối database CREATE, thiếu CONNECT proof, incoming/
outgoing membership và quyền GRANT OPTION trên database/schema/table/column/
function. Giữ old verifiers nguyên trạng; không coi row counts đúng là đủ ACL.
Không trả password hoặc raw secret GUC values: role settings chỉ giữ values của
SQL-security allowlist và names của các GUC khác; function bodies được hash trên
server. Không tuyên bố đã so giá trị secret/platform GUC ngoài allowlist. Review
platform config còn lại phải qua quy trình riêng, không xuất signing material.

Manifest review thiếu trường/pending sẽ fail **trước khi mở TCP pool**, không
có biến env bypass. Mỗi physical connection/replacement sau đó phải full admission.
Tái sử dụng singleton `createAdmittedPool`, prewarm/repair/shutdown/readiness từ
BE06.5c; không tạo pool manager hoặc mutation retries mới.

Chuẩn bị `prisma.production.config.mjs` chỉ trỏ transition PSL hiện có, không env
loader hoặc datasource URL: `npm --prefix backend run db:production:validate` và
`db:production:generate` tạo client offline, không introspect/migrate/connect DB.
Giữ scripts Local restore nguyên trạng. Deployment phải đóng gói cả generated
transition client, JSON manifests và các SQL artifacts tương đối theo repository;
chỉ upload backend/src sẽ thiếu file và fail admission. Node≥24, dependency locks
hiện có; không thêm dependency hoặc thay Prisma business models.

Budgets giữ source đã nghiệm thu: TCP5s, admission6s, acquisition/maxWait12s,
Prisma execution5s, statement15s, max/min pool5. Candidate role limit5/single
instance là proposal có gate **PENDING_MEASUREMENT**, không khẳng định Production
đủ budget. Không chạy pool5 HTTP và pool5 harness cùng role; rolling overlap bị
chặn. Nếu đo thực tế không đủ, cần review lại, không tăng deadline để PASS.

## 4. Next BFF, session và Storage

Chỉ sửa server-side `src/server/backend-auth-user.js`, không component/layout/
CSS/routing/dependency, không chỉnh chatbot/provider. Đã đọc guides cookies,
headers và fetch trong Next16.4.6 cài local trước khi sửa.

Production opt-in `NOVELY_INTEGRATION_PROFILE=production` yêu cầu:

- backend URL khớp exact server-only `NOVELY_BACKEND_ALLOWED_ORIGINS`, mọi entry
  HTTPS canonical; không wildcard/userinfo/path/localhost/empty fallback;
- pin public Supabase origin Production, exact CORS `https://novely-two.vercel.app`,
  server AUTH_SECRET≥32, không tắt TLS verification;
- Origin allowlist cho mutations, no-store/redirect:error/no retry, public requests
  không gửi session; mirror cookie HttpOnly/Lax/Path=/, host-only, **Secure bắt buộc**;
- cùng AUTH_SECRET hiện có giữa Next/Express, không rotate. HS256 và TTL1/30 ngày
  giữ nguyên; role lấy từ DB. Compatibility chỉ test bằng synthetic key, không
  đọc/so sánh Production secrets thực tế ở PC02.2.

Templates [Next](../.env.production.example) và
[Express](../backend/.env.production.example) chứa **giá trị rỗng**, không domain
backend giả hoặc credential. Chỉ allowlist chính hai template này trong gitignore.
Hosting chưa được chọn: BFF không có approved backend origin và sẽ trả503.

Storage Production phải opt-in mode riêng từ backend config; old modes vẫn deny
Production. Pin cùng project/API origin và server secret key riêng, không dựa vào
NEXT_PUBLIC_ credentials. Giữ buckets avatars/covers public-read **2MiB**; application
covers≤**768000 bytes**, avatar≤2MiB, MIME/magic bytes/actor/UUID/ownership checks
giữ nguyên. Không tạo/đổi bucket/policy. Old-avatar/cover deletion disabled; cleanup
new owned image khi chắc rollback, giữ ảnh khi commit unknown như source BE03/04.
Mock HTTP kiểm upload/cleanup, không upload/xóa object Production hoặc Staging.

## 5. Kiểm thử và evidence

Không chạy lại full BE01–BE06, activation hoặc PC02.1 audit suites. Targeted tests
và Local evidence được tổng hợp ở bảng dưới; không coi mock verifier là runtime
PG17/TLS evidence. Local delta chỉ chạy trên DB clone metadata trống, host127.0.0.1,
LOGIN novely_runtime_prod hạn chế; không dùng admin làm HTTP runtime.

| Nhóm | Kết quả |
| --- | --- |
| New offline config/BFF/Storage/JWT/verifier tests | 47/47 PASS; đủ positive synthetic fixture, 20 metadata-drift cases, TLS/role/endpoint/CA rejection, DB CREATE/GRANT OPTION/membership và pending review guard |
| Local SQL/security/HTTP + recovery | 9/9 PASS, gồm parent và 8 subtests: 156/13/44/7 delta, preserved metadata, restricted LOGIN denials, Auth/session, atomic promotion rollback, Writer/views concurrency, Library privacy/cascade, exact inverse |
| Related backend config/old admission/Storage/parser/readiness regression | 93/93 PASS |
| Related BFF/Auth/Library/Social/Writer/chatbot regression | 25/25 PASS |
| Scoped lint | PASS; không thay UI hoặc disable rule |
| Production Prisma validate/generate | PASS, offline không datasource URL; generated transition index không đổi bytes. Warning composite SetNull đã có, không sửa PSL/FK |
| Next production build | **PASS với webpack + font mock, network bị chặn**, đầy đủ routes gồm chatbot. Default Turbopack build bị blocked ở Google Fonts; không phải live deployment/font/provider evidence |

Tổng Node test cases: **174/174 PASS**, không skip. Receipts/logs ignored:
`backend/.local/pc02-2/`. Public CA test fixture có only certificate; không key.
`preparation-receipt.json` ghi UTC timestamp, base Git SHA, hashes thực tế của
28 scoped files chưa commit, các log/test totals và limitations; không gán base
SHA là commit đã chứa implementation mới. Syntax và git diff --check PASS,
đã kiểm cả whitespace của files untracked; raw SHA/LF của bốn artifacts PASS.

Các khác biệt đã xử lý/phân loại:

- Test harness phải dùng đúng multipart/DTO của contract, chỉ map database-scoped
  grants/settings từ postgres sang disposable DB; original guarded proposal
  được kiểm tra từ chối Local target, không thay Production guard để chạy test.
- No-context UPDATE có thể trả rowCount0 bởi RLS; test còn kiểm actor-author
  counter tampering bị42501 và counter giữ nguyên. Không chỉ đếm HTTP status.
- Local legacy function CRLF khác raw hashes PG17; bảy new bodies khớp raw exact,
  tám legacy bodies không đổi byte trước/sau. LF source parity được ghi riêng,
  không normalize runtime verifier. PG18 NOT NULL catalog khác constraints PG17;
  diagnostic READ ONLY Local xác nhận **114 NOT NULL constraints** thêm vào
  103 constraints core (37 CHECK/34 FK/21 PK/11 UNIQUE). Projection bỏ riêng
  type `n` khớp reviewed PG17 source hash; không dùng projection đó trong runtime
  verifier hoặc sửa pinned hashes. Table/index/trigger surfaces khớp source baseline.
- Preserved inventory gồm cluster roles; concurrent Local suites tạo/xóa role có
  thể làm recovery hash drift. Chạy Local security test độc lập thì exact hash
  PASS; runbook yêu cầu security window/quiescence, không nới snapshot predicate.
- Original offline Turbopack build bị chặn Google Fonts (Geist/Geist Mono).
  Không đổi font/layout/CSS hoặc mở network để sửa. Offline webpack compilation
  dùng Next font-loader mock hook từ package cài local; phải phân biệt kết quả
  compilation đó với normal font-fetch build/deployment thực tế.

## 6. Readiness và điều kiện PC02.3

Đã chuẩn bị [runbook PC02.3](pc02-3-production-cutover-runbook.md): fresh backup và
verified restore, fresh catalog/data/TLS preflight, independent manifest review,
controlled SQL transaction/NOLOGIN candidate/LOGIN sau COMMIT, connection budget,
Storage và BFF gates, unknown outcome và exact inverse recovery. Giữ website cũ
và không merge main trước Backend sẵn sàng vì Vercel tự deploy.

**Đủ để review candidate local; chưa đủ activation/deployment.** Các blockers:

1. `PENDING_HOSTING_SELECTION`: người dùng xác nhận chưa chọn Express hosting/origin.
2. `PENDING_INDEPENDENT_REVIEW`: six platform event descriptors, preserved ACL/
   role/default snapshot và raw legacy-function parity trên Production PG17 cần
   evidence/review độc lập; SQL token và manifest intentionally fail closed.
3. `PENDING_MEASUREMENT`: total project/role budget và single-instance deployment.
4. Hai missing statistics cần investigation READ ONLY riêng, đặc biệt positive
   historical views; không tự repair hoặc bật view path khi chưa có quyết định.
5. Fresh backup/verified restore/preflight, credential injection/AUTH_SECRET equality,
   live LOGIN/admission/health/Storage checks và approval PC02.3 chưa thực hiện.

## 7. Files thay đổi

- `.gitattributes`, `.gitignore`, `backend/.gitignore` — pin LF cho hai new hashed
  artifacts và chỉ allowlist hai credential-free template files.
- `.env.production.example`, `backend/.env.production.example`.
- `backend/src/config/production.js`, `database.js`, `env.js`.
- `backend/prisma.production.config.mjs`, `backend/package.json` (chỉ scripts).
- `backend/src/database/prisma.js`, `verify-production.js`, `production-plan.json`,
  `production-policies.json`.
- `backend/scripts/sql/production-preserved-security.sql`.
- `backend/src/modules/users/supabase-avatar-storage.js`,
  `backend/src/modules/novels/cover-storage.js`.
- `src/server/backend-auth-user.js`.
- `database/proposals/pc02-production-access.sql`, `pc02-production-recovery.sql`.
- `database/checks/pc02-2-statistics-readonly.sql`.
- `backend/production-prep-tests/{config-admission,bff,verifier,sql-local}.test.js`,
  `public-ca.fixture.json`.
- `docs/pc02-2-production-runtime-preparation.md`,
  `docs/pc02-3-production-cutover-runbook.md`.

Không sửa old Local/Staging/Foundation verifiers/manifests, existing proposals,
Prisma business models hoặc migration/schema. Không đổi database source Local,
Production/Staging, Vercel hoặc env thực. Fixtures/temporary DB/roles đã dọn;
không reset sequence hoặc xóa dữ liệu manual. Không stage/commit/push/merge.

## 8. PC02.2 Final Review

**PASS cho local candidate / sẵn sàng commit để review; NOT READY cho activation.**
Đã review 28 files, đối chiếu SQL/grants/policies/definer bodies với BE03–BE06,
recovery inverse, TLS/identity/pool, BFF/cookie/CORS/JWT/Storage và packaging.
Không sửa UI/chatbot/old verifier hoặc mở quyền cloud.

Findings P2 đã sửa local:

1. **Default-port inconsistency:** config chấp nhận omitted port như PostgreSQL
   5432 nhưng verifier so `.port === '5432'` sẽ từ chối connection hợp lệ. Verifier
   hiện dùng cùng default5432; explicit6543/wrong host/role/TLS vẫn bị từ chối.
2. **ACL provenance gap:** preserved snapshot chưa có grantor ở table/column/
   schema/database/default ACL và membership. Đã thêm grantor, sort đầy đủ cả
   grantor/flags để tránh digest bỏ sót grant-chain drift hoặc thứ tự không ổn
   định khi nhiều grantors. Không đổi grant thật hoặc fingerprint lấy từ cloud.
3. **Recovery session setup:** thêm explicit pg_catalog,public,pg_temp search_path
   như access/runtime để tránh phụ thuộc admin session và canonical signatures.

Operational gate được làm rõ: candidate ingress phải private/đóng hoặc health-only
trong verification window. Guest views là writes; CORS/Origin không ngăn server
caller giả Origin. Không public Backend chỉ vì BFF chưa switch hoặc health200.
Phương án ingress phụ thuộc hosting, vẫn pending; không thay business Auth/API.

Raw artifact hashes của candidate được cập nhật từ local SQL bytes đã sửa;
`preservedSecuritySha256`, event inventory, review và budget vẫn pending/NULL.
Không điền hay tự chấp nhận Production metadata hashes. Metadata recipe mới phải
được review trước khi thu baseline PC02.3.

Targeted rerun: **57/57 PASS = 48 offline + 9 Local SQL/LOGIN/HTTP/recovery**.
Giữ evidence 174/174 của lượt implementation; thêm một default-port regression
case nên hiện có **175 unique test cases** khi tính cả 118 regression cases cũ
không đổi. Không cộng 174+57 hoặc gọi đây là full suite mới chạy một lần.
Prisma generation, BFF source/build và unrelated suites không chạy lại vì logic
đó không đổi. Lint/syntax/whitespace/hash checks được cập nhật cho final review.

Danh mục approval được chốt tại mục **“Danh mục approval READ ONLY chính xác”**
trong runbook PC02.3: RO1 admin-only audit, RO2 statistics investigation, RO3
preserved ACL, RO4 trust paths và RO5 capacity. Backup/restore và apply/LOGIN/
deploy là approval riêng. Không chạy audit runner default mode có nhánh Staging.

Blockers không thay đổi: `PENDING_HOSTING_SELECTION`, independent fresh PG17
baseline/trust review, measured single-process/pool budget, missing-statistics
investigation, fresh verified backup/restore và live LOGIN/readiness/Storage/
session config evidence. Giữ website main hiện tại; không merge trước Backend
ready. Default Turbopack/font fetch chưa được xác minh online; offline webpack
font mock chỉ là compilation evidence. Không còn finding nghiêm trọng chưa xử lý
cản commit **candidate**; commit không đồng nghĩa approval apply/deploy.

Baseline `preparation-receipt.json` giữ nguyên để truy vết evidence trước review;
receipt mới `backend/.local/pc02-2/final-review-receipt.json` ghi source hashes và
targeted evidence sau sửa. Không đọc admin secret, kết nối cloud, tạo role cloud,
deploy hoặc stage/commit/push/merge trong final review.

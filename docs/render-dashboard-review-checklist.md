> CURRENT: Production attempt05 PASS. Follow [release handoff](production-render-release.md); old recovered attempts described below are historical. Owner approval/budget unchanged.

# Novely — Review và cấu hình Render Dashboard

Checkpoint ngày 02/12/2026, tiếp tục từ commit
`4232261d1bab547babc5d1b311bad5e37e1d4d45`.

Người dùng trực tiếp cấu hình Render bằng tài khoản GitHub. **Không cần Render
API key.** Render Free/0 đồng, pool1 mỗi instance, role limit2, overlap tối đa hai
instances và rủi ro capacity/memory của pilot có giám sát đã được owner chấp nhận;
không xin lại approval này và không tuyên bố capacity đầy đủ PASS.

**Owner-approved Production activation PASS; Render deployment manual pending.**
Tài liệu này là checklist/template, không phải review receipt đã được xác nhận.

## 1. Owner approval and Production activation PASS

No independent reviewer or API key is needed. Actual runtime LOGIN, full admission,
singleton and HTTP health/readiness passed; see [release evidence](production-render-release.md).
Keep business ingress closed for manual Render deployment. No further budget review.

## 2. Cấu hình Render cho release đã xác minh

Dashboard → **New → Web Service → Git Provider → heimingtou/Novely**.

| Trường | Giá trị |
| --- | --- |
| Name | `novely-express` (nếu tên bận, dùng tên khác và ghi lại URL thực được cấp) |
| Language/Runtime | Node |
| Region | Singapore |
| Branch | `integration/backend-be01-be06` |
| Root Directory | **Để trống** |
| Instance Type/Plan | **Free** |
| Auto-Deploy | **Off** |
| Health Check Path | `/api/v1/health/ready` |
| Max Shutdown Delay | 20 giây, nếu Dashboard cung cấp trường này |
| Pre-deploy Command | Để trống |

Build Command, một dòng:

```sh
npm ci --prefix backend --include=dev && npm run build --prefix backend && npm prune --prefix backend --omit=dev
```

Start Command:

```sh
npm start --prefix backend
```

Không chọn Root Directory `backend`: runtime cần các SQL/manifests ở repository
root để kiểm hashes. Không tạo Render Postgres, disk, cron, worker hoặc tài nguyên
trả phí. Không thêm payment method cho workspace demo 0 đồng; hết quota thì dừng,
không nâng gói. Workspace Settings → Overlapping Deploy Policy → **Wait**; mỗi
lần chỉ một deployment, chờ instance cũ dừng hoàn toàn trước lần tiếp theo.

Việc bấm **Deploy web service** khởi tạo build/deployment đầu tiên ngay, kể cả
khi Auto-Deploy Off. Chỉ bấm khi đã chọn đúng release, import env và chuẩn bị CA.

## 3. Environment Variables

Điền các giá trị không bí mật sau trong Advanced/Environment:

```dotenv
NODE_VERSION=24
NODE_ENV=production
DATABASE_PROFILE=supabase-social-production
PRODUCTION_BUSINESS_INGRESS=closed
SUPABASE_PROJECT_REF=sctbtzvlzrhrhqveceln
SUPABASE_DB_HOST=aws-0-ap-southeast-2.pooler.supabase.com
SUPABASE_DB_ROLE=novely_runtime_prod
DATABASE_CA_FILE=/etc/secrets/prod-ca-2021.crt
CORS_ORIGINS=https://novely-two.vercel.app
SUPABASE_STORAGE_PROJECT_REF=sctbtzvlzrhrhqveceln
SUPABASE_STORAGE_URL=https://sctbtzvlzrhrhqveceln.supabase.co
SUPABASE_COVER_STORAGE_PROJECT_REF=sctbtzvlzrhrhqveceln
SUPABASE_COVER_STORAGE_URL=https://sctbtzvlzrhrhqveceln.supabase.co
```

**Không tự đặt PORT**: ứng dụng đọc biến Render cấp. Không đặt thêm pool-size
override; pool1 đã được pin trong source. Không đặt TLS bypass, old-image deletion
hoặc biến Staging. Không import nguyên env quản trị hoặc env Staging vào service.

Bốn biến bí mật chỉ điền từ nguồn ngoài Git, không gửi qua chat:

| Biến | Nguồn/điều kiện |
| --- | --- |
| `DATABASE_URL` | Credential **role mới** `novely_runtime_prod` sau activation/provisioning đã duyệt; username dạng `novely_runtime_prod.sctbtzvlzrhrhqveceln`, host pin ở trên, port5432/database postgres, password URL-encoded, query `schema=public` |
| `AUTH_SECRET` | Giữ **đúng giá trị Production Next hiện có**, không tự sinh hoặc rotate |
| `SUPABASE_STORAGE_SECRET_KEY` | Server key hiện có, đã xác minh đúng Production project |
| `SUPABASE_COVER_STORAGE_SECRET_KEY` | Server key hiện có, đã xác minh đúng Production project |

Role mới đã được provision và nghiệm thu trong attempt05. Dùng file Render env
ngoài Git đã chuẩn bị theo release handoff. Không dùng password
postgres, role `novely_backend`, credential Staging hoặc URL placeholder thay thế.
Giữ nguyên hai buckets hiện tại; bucket covers2MiB, backend limit768000 bytes.

## 4. Secret File và TLS

Environment → Secret Files → Add file:

- File name: `prod-ca-2021.crt`.
- Nội dung: public CA đã dùng và review tại `D:\prod-ca-2021.crt`, giữ nguyên bytes.
- Runtime path: `/etc/secrets/prod-ca-2021.crt`.

Hash CA đã pin:
`700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7`.
Không upload audit env hay DB password vào Secret File CA. Nếu form tạo service
chưa có Secret Files, hoàn tất mục này tại Environment sau khi service được tạo
ở phase đã được phép; thiếu CA thì giữ deploy chưa ready, bổ sung rồi deploy lại.
Không đổi health check sang liveness hoặc tắt TLS để vượt lỗi cấu hình.

## 5. Deploy the published verified release with ingress closed

Use the release SHA and external env/CA described in
[Production release handoff](production-render-release.md). No owner/budget approval
needs repeating. Do not use an admin/Foundation credential. Do not merge main or
change Vercel. Verify actual Render HTTPS health200, ready200 and business503.

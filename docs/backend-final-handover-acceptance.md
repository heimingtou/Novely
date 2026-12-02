# BE01–BE06 final handover & deployment preparation

Local handover PASS; Production activation vẫn PENDING. Điểm vào duy nhất:
[BACKEND_HANDOVER.md](../BACKEND_HANDOVER.md), gồm quickstart, API contracts,
env inventory, workflow BE07–BE10 và một checklist Production cùng đường xử lý
ngắn nhất. Các reports cũ giữ evidence; README backend được cập nhật để không
còn hướng dẫn BE04 chưa browser/registration chưa giới hạn72 bytes lỗi thời.

Thay đổi local: thêm npm build alias cho offline Prisma generation, provider-neutral
deployment.json (spec, không auto-deploy), hai Staging env templates trống secrets,
gitignore exceptions đúng hai templates, navigation README và handover. Không
thay runtime/router/schema/grants/manifest/Next source/chatbot/dependencies.

Validation thực chạy: `npm run build --prefix backend` PASS, Prisma7.10.1 generate
transition client thành công, không datasource URL/DB connection trong build config.
JSON parsing/link checks, git diff/cached whitespace và staged allowlist/secrets
được kiểm trước bàn giao. Không lặp119 PC02.3A/219 RO1 hoặc BE01–BE06 suites vì
không đổi runtime behavior; reuse các acceptance reports được liên kết.

Generated client ignored; không đóng gói .env hoặc workspace secrets. Staging
browser cần env riêng được team lead cấp và đúng một runtime pool. Build/start/
health/readiness/SIGTERM/packaging/PORT đã đối chiếu source hiện có. Không khởi
động server trong lượt bàn giao để tránh mở cloud connections/pool trùng.

Blockers chỉ còn thuộc activation: independent trusted baseline/platform review;
capacity/headroom và memory SEVERE cần evidence (Metrics M1/M2 còn là proposal,
chưa gọi API/đọc key); fresh backup/verified restore approval; hosting HTTPS/ingress/
secret delivery; controlled activation và BFF/Vercel switch được phê duyệt riêng.
Không để các gate này cản commit source candidate. Không bắt đầu BE07–BE10,
commit/push/merge hoặc deploy trong task này.

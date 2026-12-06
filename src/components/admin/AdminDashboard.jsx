"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  BarChart3,
  BookOpen,
  CheckCircle2,
  EyeOff,
  Flag,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useI18n } from "@/components/i18n/LocaleProvider";
import { adminAction } from "@/app/admin/actions";

const SYSTEM_MODULES = [
  { key: "foundation", code: "BE01–BE04", label: "Nền tảng, Auth, Truyện & Chương", alwaysOn: true },
  { key: "libraryPrivacy", code: "BE05", label: "Thư viện & Tiến độ đọc" },
  { key: "socialEnabled", code: "BE06", label: "Tương tác (Thích, Bình luận, Đánh giá)" },
  { key: "notificationsEnabled", code: "BE06.7", label: "Thông báo người dùng" },
  { key: "forumEnabled", code: "BE07", label: "Diễn đàn cộng đồng" },
  { key: "adminEnabled", code: "BE08", label: "Phân tích & Quản trị" },
];

export default function AdminDashboard({
  accountId,
  initialError = "",
  initialOverview = null,
  initialReports = { data: [], meta: { page: 1, total: 0, totalPages: 0 } },
  initialNovels = { data: [], meta: { page: 1, total: 0, totalPages: 0 } },
  initialUsers = { data: [], meta: { page: 1, total: 0, totalPages: 0 } },
  initialSystemStatus = null,
}) {
  const { locale, t } = useI18n();
  const [activeTab, setActiveTab] = useState("overview");
  const [overview, setOverview] = useState(initialOverview);
  const [windowDays, setWindowDays] = useState(initialOverview?.windowDays || 30);
  const [systemStatus, setSystemStatus] = useState(initialSystemStatus);
  const [reports, setReports] = useState(initialReports?.data || []);
  const [reportFilter, setReportFilter] = useState("all");
  const [novels, setNovels] = useState(initialNovels?.data || []);
  const [novelQuery, setNovelQuery] = useState("");
  const [novelPublished, setNovelPublished] = useState("all");
  const [users, setUsers] = useState(initialUsers?.data || []);
  const [userQuery, setUserQuery] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState("all");
  const [busyKey, setBusyKey] = useState("");
  const [error, setError] = useState(initialError);
  const [notice, setNotice] = useState("");

  const maxDailyViews = useMemo(() => {
    const series = overview?.dailySeries || [];
    return Math.max(1, ...series.map((d) => Number(d.views || 0)));
  }, [overview]);

  async function refreshOverview(days = windowDays) {
    setBusyKey("overview");
    setError("");
    const [ov, sys] = await Promise.all([
      adminAction(accountId, "overview", null, { days }),
      adminAction(accountId, "systemStatus"),
    ]);
    setBusyKey("");
    if (!ov.ok) { setError(ov.error); return; }
    setOverview(ov.data);
    setWindowDays(days);
    if (sys.ok) setSystemStatus(sys.data);
  }

  async function loadReports(status = reportFilter) {
    setBusyKey("reports");
    setError("");
    const res = await adminAction(accountId, "listReports", null, { status, page: 1, limit: 20 });
    setBusyKey("");
    if (!res.ok) { setError(res.error); return; }
    setReports(res.data?.data || []);
    setReportFilter(status);
  }

  async function handleResolveReport(reportId, status, hidePost = false) {
    setBusyKey(`report:${reportId}`);
    setError("");
    setNotice("");
    const res = await adminAction(accountId, "resolveReport", reportId, { status, hidePost });
    setBusyKey("");
    if (!res.ok) { setError(res.error); return; }
    setReports((current) => current.map((item) => (
      item.reportId === reportId
        ? {
          ...item,
          status: res.data?.status ?? status,
          post: item.post ? { ...item.post, status: res.data?.postHidden ? "hidden" : item.post.status } : item.post,
        }
        : item
    )));
    setNotice(res.data?.postHidden ? "Đã xử lý báo cáo và ẩn bài viết." : "Đã cập nhật trạng thái báo cáo.");
    refreshOverview(windowDays);
  }

  async function loadNovels(nextQuery = novelQuery, nextPublished = novelPublished) {
    setBusyKey("novels");
    setError("");
    const res = await adminAction(accountId, "listNovels", null, { q: nextQuery, published: nextPublished, page: 1, limit: 20 });
    setBusyKey("");
    if (!res.ok) { setError(res.error); return; }
    setNovels(res.data?.data || []);
    setNovelPublished(nextPublished);
  }

  async function handleModerateNovel(novelId, action) {
    setBusyKey(`novel:${novelId}`);
    setError("");
    setNotice("");
    const res = await adminAction(accountId, "moderateNovel", novelId, { action });
    setBusyKey("");
    if (!res.ok) { setError(res.error); return; }
    setNovels((current) => current.map((item) => (
      item.novelId === novelId ? { ...item, published: Boolean(res.data?.published) } : item
    )));
    setNotice(action === "publish" ? "Đã xuất bản truyện." : "Đã gỡ xuất bản truyện.");
    refreshOverview(windowDays);
  }

  async function loadUsers(nextQuery = userQuery, nextRole = userRoleFilter) {
    setBusyKey("users");
    setError("");
    const res = await adminAction(accountId, "listUsers", null, { q: nextQuery, role: nextRole, page: 1, limit: 20 });
    setBusyKey("");
    if (!res.ok) { setError(res.error); return; }
    setUsers(res.data?.data || []);
    setUserRoleFilter(nextRole);
  }

  async function handleRoleChange(targetUserId, role) {
    setBusyKey(`user:${targetUserId}`);
    setError("");
    setNotice("");
    const res = await adminAction(accountId, "updateUserRole", targetUserId, { role });
    setBusyKey("");
    if (!res.ok) { setError(res.error); return; }
    setUsers((current) => current.map((u) => (u.id === targetUserId ? { ...u, role: res.data?.role ?? role } : u)));
    setNotice("Đã cập nhật vai trò người dùng.");
  }

  const formatDate = (value) => {
    const ts = Date.parse(value || "");
    if (!Number.isFinite(ts)) return "—";
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(ts);
  };

  const totals = overview?.totals || {};

  return (
    <main className="admin-shell">
      <div className="admin-container">
        <header className="admin-header">
          <div className="admin-title-group">
            <div className="admin-badge-icon" aria-hidden="true">
              <ShieldCheck size={26} />
            </div>
            <div>
              <h1>{t("Quản trị & Thống kê")}</h1>
              <p>{t("Theo dõi số liệu hệ thống, kiểm duyệt nội dung và quản lý người dùng Novely")}</p>
            </div>
          </div>

          <button
            type="button"
            className="admin-btn-outline"
            disabled={busyKey === "overview"}
            onClick={() => refreshOverview(windowDays)}
          >
            <RefreshCw size={16} />
            <span>{t("Làm mới số liệu")}</span>
          </button>
        </header>

        {error && (
          <div className="admin-alert-error" role="alert">
            {t(error)}
          </div>
        )}

        {notice && (
          <div className="admin-alert-status" role="status">
            {t(notice)}
          </div>
        )}

        <nav className="admin-tabs" role="tablist" aria-label={t("Chức năng quản trị")}>
          {[
            { key: "overview", icon: BarChart3, label: "Tổng quan & Thống kê" },
            { key: "reports", icon: Flag, label: "Kiểm duyệt báo cáo", badge: totals.pendingReports },
            { key: "novels", icon: BookOpen, label: "Quản lý truyện" },
            { key: "users", icon: Users, label: "Quản lý người dùng" },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                className={`admin-tab ${activeTab === tab.key ? "is-active" : ""}`}
                onClick={() => setActiveTab(tab.key)}
              >
                <Icon size={16} />
                <span>{t(tab.label)}</span>
                {typeof tab.badge === "number" && (
                  <span className="admin-tab-count">{tab.badge}</span>
                )}
              </button>
            );
          })}
        </nav>

        {/* TAB 1: TỔNG QUAN & THỐNG KÊ */}
        {activeTab === "overview" && (
          <section className="admin-section" aria-label={t("Tổng quan & Thống kê")}>
            <div className="admin-kpi-grid">
              {[
                { label: "Người dùng", value: totals.users ?? 0 },
                { label: "Truyện đã xuất bản", value: totals.publishedNovels ?? 0, sub: `${totals.draftNovels ?? 0} ${t("bản nháp")}` },
                { label: "Chương đã đăng", value: totals.chapters ?? 0 },
                { label: "Tổng lượt đọc", value: Number(totals.totalViews ?? 0).toLocaleString(locale) },
                { label: "Bình luận & Đánh giá", value: (totals.comments ?? 0) + (totals.reviews ?? 0) },
                { label: "Bài viết diễn đàn", value: totals.forumPosts ?? 0 },
                { label: "Báo cáo chờ xử lý", value: totals.pendingReports ?? 0, highlight: (totals.pendingReports ?? 0) > 0 },
              ].map((kpi) => (
                <article key={kpi.label} className={`admin-kpi-card ${kpi.highlight ? "is-warn" : ""}`}>
                  <span className="admin-kpi-label">{t(kpi.label)}</span>
                  <strong className="admin-kpi-value">{kpi.value}</strong>
                  {kpi.sub && <span className="admin-kpi-sub">{kpi.sub}</span>}
                </article>
              ))}
            </div>

            <div className="admin-two-col">
              <article className="admin-card">
                <div className="admin-card-head">
                  <h2>{t("Lượt đọc & yêu thích theo ngày")}</h2>
                  <select
                    aria-label={t("Khoảng thời gian thống kê")}
                    className="admin-select"
                    value={windowDays}
                    onChange={(e) => refreshOverview(Number(e.target.value))}
                  >
                    <option value={7}>{t("7 ngày qua")}</option>
                    <option value={14}>{t("14 ngày qua")}</option>
                    <option value={30}>{t("30 ngày qua")}</option>
                    <option value={90}>{t("90 ngày qua")}</option>
                  </select>
                </div>

                {(overview?.dailySeries || []).length === 0 ? (
                  <p className="admin-empty">{t("Chưa có dữ liệu tương tác theo ngày.")}</p>
                ) : (
                  <div className="admin-bar-list">
                    {overview.dailySeries.map((row) => (
                      <div key={row.day} className="admin-bar-row">
                        <span className="admin-bar-day">{row.day}</span>
                        <div className="admin-bar-track">
                          <div
                            className="admin-bar-fill"
                            style={{ width: `${Math.max(4, Math.round((Number(row.views || 0) / maxDailyViews) * 100))}%` }}
                          />
                        </div>
                        <span className="admin-bar-num">
                          {Number(row.views || 0).toLocaleString(locale)} {t("lượt đọc")} · {Number(row.likes || 0)} {t("thích")}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </article>

              <article className="admin-card">
                <div className="admin-card-head">
                  <h2>{t("Truyện nổi bật nhất")}</h2>
                </div>
                {(overview?.topNovels || []).length === 0 ? (
                  <p className="admin-empty">{t("Chưa có truyện xuất bản.")}</p>
                ) : (
                  <ul className="admin-top-list">
                    {overview.topNovels.map((novel, index) => (
                      <li key={novel.novelId} className="admin-top-item">
                        <span className="admin-top-rank">#{index + 1}</span>
                        <div className="admin-top-meta">
                          <Link href={`/novels/${novel.slug}`} className="admin-link-strong">
                            {novel.title}
                          </Link>
                          <span>{novel.authorName} · {novel.chapterCount} {t("chương")}</span>
                        </div>
                        <span className="admin-top-stats">
                          {Number(novel.views || 0).toLocaleString(locale)} {t("lượt xem")}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            </div>

            <article className="admin-card">
              <div className="admin-card-head">
                <h2>
                  <Activity size={18} /> {t("Trạng thái tích hợp hệ thống (BE01–BE09)")}
                </h2>
                {systemStatus && (
                  <span className="admin-pill-neutral">
                    Profile: {systemStatus.databaseProfile} · Node {systemStatus.nodeVersion}
                  </span>
                )}
              </div>
              <div className="admin-status-grid">
                {SYSTEM_MODULES.map((mod) => {
                  const active = mod.alwaysOn || Boolean(systemStatus?.modules?.[mod.key]);
                  return (
                    <div key={mod.key} className="admin-status-item">
                      <div>
                        <strong>{mod.code}</strong>
                        <p>{t(mod.label)}</p>
                      </div>
                      <span className={`admin-status-badge ${active ? "is-on" : "is-off"}`}>
                        {t(active ? "Đã kích hoạt" : "Chưa bật")}
                      </span>
                    </div>
                  );
                })}
              </div>
            </article>
          </section>
        )}

        {/* TAB 2: KIỂM DUYỆT BÁO CÁO */}
        {activeTab === "reports" && (
          <section className="admin-section" aria-label={t("Kiểm duyệt báo cáo")}>
            <div className="admin-toolbar">
              <div className="admin-filter-pills">
                {[
                  { key: "all", label: "Tất cả" },
                  { key: "pending", label: "Chờ xử lý" },
                  { key: "resolved", label: "Đã xử lý" },
                  { key: "dismissed", label: "Đã bỏ qua" },
                ].map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className={`admin-filter-pill ${reportFilter === item.key ? "is-active" : ""}`}
                    onClick={() => loadReports(item.key)}
                  >
                    {t(item.label)}
                  </button>
                ))}
              </div>
            </div>

            {reports.length === 0 ? (
              <div className="admin-card">
                <p className="admin-empty">{t("Không có báo cáo nào trong mục này.")}</p>
              </div>
            ) : (
              <div className="admin-list-stack">
                {reports.map((rep) => (
                  <article key={rep.reportId} className="admin-card admin-row-card">
                    <div className="admin-row-main">
                      <div className="admin-row-head">
                        <span className={`admin-status-badge ${rep.status === "pending" ? "is-warn" : rep.status === "resolved" ? "is-on" : "is-neutral"}`}>
                          {t(rep.status === "pending" ? "Chờ xử lý" : rep.status === "resolved" ? "Đã xử lý" : "Đã bỏ qua")}
                        </span>
                        <span className="admin-muted">{formatDate(rep.createdAt)}</span>
                      </div>
                      <h3>
                        <Link href={`/forum/${rep.post?.id}`} className="admin-link-strong">
                          {rep.post?.title || `#${rep.post?.id}`}
                        </Link>
                      </h3>
                      <p className="admin-reason">{t("Lý do:")} {rep.reason}</p>
                      <p className="admin-muted">
                        {t("Người báo cáo:")} {rep.reporter?.username} · {t("Tác giả bài:")} {rep.post?.author?.username} · {t("Trạng thái bài:")} {rep.post?.status}
                      </p>
                    </div>

                    {rep.status === "pending" && (
                      <div className="admin-row-actions">
                        <button
                          type="button"
                          className="admin-btn-danger"
                          disabled={busyKey === `report:${rep.reportId}`}
                          onClick={() => handleResolveReport(rep.reportId, "resolved", true)}
                        >
                          <EyeOff size={15} />
                          <span>{t("Ẩn bài & Xử lý")}</span>
                        </button>
                        <button
                          type="button"
                          className="admin-btn-outline"
                          disabled={busyKey === `report:${rep.reportId}`}
                          onClick={() => handleResolveReport(rep.reportId, "resolved", false)}
                        >
                          <CheckCircle2 size={15} />
                          <span>{t("Chỉ đánh dấu đã xử lý")}</span>
                        </button>
                        <button
                          type="button"
                          className="admin-btn-outline"
                          disabled={busyKey === `report:${rep.reportId}`}
                          onClick={() => handleResolveReport(rep.reportId, "dismissed", false)}
                        >
                          <span>{t("Bỏ qua")}</span>
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: QUẢN LÝ TRUYỆN */}
        {activeTab === "novels" && (
          <section className="admin-section" aria-label={t("Quản lý truyện")}>
            <form
              className="admin-toolbar"
              onSubmit={(e) => {
                e.preventDefault();
                loadNovels(novelQuery, novelPublished);
              }}
            >
              <div className="admin-search-wrap">
                <Search size={16} />
                <input
                  id="admin-novel-search"
                  name="adminNovelSearch"
                  type="text"
                  aria-label={t("Tìm truyện hoặc tác giả")}
                  placeholder={t("Tìm theo tên truyện hoặc tác giả…")}
                  value={novelQuery}
                  onChange={(e) => setNovelQuery(e.target.value)}
                />
              </div>
              <select
                aria-label={t("Lọc trạng thái xuất bản")}
                className="admin-select"
                value={novelPublished}
                onChange={(e) => loadNovels(novelQuery, e.target.value)}
              >
                <option value="all">{t("Tất cả")}</option>
                <option value="true">{t("Đã xuất bản")}</option>
                <option value="false">{t("Bản nháp / Đã ẩn")}</option>
              </select>
              <button type="submit" className="admin-btn-primary">{t("Tìm kiếm")}</button>
            </form>

            {novels.length === 0 ? (
              <div className="admin-card">
                <p className="admin-empty">{t("Không tìm thấy truyện phù hợp.")}</p>
              </div>
            ) : (
              <div className="admin-list-stack">
                {novels.map((novel) => (
                  <article key={novel.novelId} className="admin-card admin-row-card">
                    <div className="admin-row-main">
                      <div className="admin-row-head">
                        <span className={`admin-status-badge ${novel.published ? "is-on" : "is-off"}`}>
                          {t(novel.published ? "Đã xuất bản" : "Bản nháp / Đã ẩn")}
                        </span>
                        <span className="admin-muted">{novel.chapterCount} {t("chương")} · {Number(novel.views || 0).toLocaleString(locale)} {t("lượt xem")}</span>
                      </div>
                      <h3>
                        <Link href={`/novels/${novel.slug}`} className="admin-link-strong">{novel.title}</Link>
                      </h3>
                      <p className="admin-muted">{t("Tác giả:")} {novel.author?.username}</p>
                    </div>
                    <div className="admin-row-actions">
                      <button
                        type="button"
                        className={novel.published ? "admin-btn-danger" : "admin-btn-primary"}
                        disabled={busyKey === `novel:${novel.novelId}`}
                        onClick={() => handleModerateNovel(novel.novelId, novel.published ? "unpublish" : "publish")}
                      >
                        {t(novel.published ? "Gỡ xuất bản" : "Xuất bản")}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 4: QUẢN LÝ NGƯỜI DÙNG */}
        {activeTab === "users" && (
          <section className="admin-section" aria-label={t("Quản lý người dùng")}>
            <form
              className="admin-toolbar"
              onSubmit={(e) => {
                e.preventDefault();
                loadUsers(userQuery, userRoleFilter);
              }}
            >
              <div className="admin-search-wrap">
                <Search size={16} />
                <input
                  id="admin-user-search"
                  name="adminUserSearch"
                  type="text"
                  aria-label={t("Tìm người dùng")}
                  placeholder={t("Tìm theo tên tài khoản hoặc email…")}
                  value={userQuery}
                  onChange={(e) => setUserQuery(e.target.value)}
                />
              </div>
              <select
                aria-label={t("Lọc theo vai trò")}
                className="admin-select"
                value={userRoleFilter}
                onChange={(e) => loadUsers(userQuery, e.target.value)}
              >
                <option value="all">{t("Tất cả vai trò")}</option>
                <option value="reader">{t("Độc giả")}</option>
                <option value="author">{t("Tác giả")}</option>
                <option value="admin">{t("Quản trị viên")}</option>
              </select>
              <button type="submit" className="admin-btn-primary">{t("Tìm kiếm")}</button>
            </form>

            {users.length === 0 ? (
              <div className="admin-card">
                <p className="admin-empty">{t("Không tìm thấy người dùng phù hợp.")}</p>
              </div>
            ) : (
              <div className="admin-list-stack">
                {users.map((u) => {
                  const isSelf = u.id === accountId;
                  return (
                    <article key={u.id} className="admin-card admin-row-card">
                      <div className="admin-row-main">
                        <h3>
                          <Link href={`/users/${u.id}`} className="admin-link-strong">{u.username}</Link>
                          {isSelf && <span className="admin-pill-neutral">{t("Bạn")}</span>}
                        </h3>
                        <p className="admin-muted">
                          {u.email} · {u.novelCount} {t("truyện")} · {t("Tham gia:")} {formatDate(u.createdAt)}
                        </p>
                      </div>
                      <div className="admin-row-actions">
                        <label htmlFor={`user-role-${u.id}`} className="admin-muted">{t("Vai trò")}</label>
                        <select
                          id={`user-role-${u.id}`}
                          aria-label={t("Vai trò của {0}", [u.username])}
                          className="admin-select"
                          value={u.role}
                          disabled={isSelf || busyKey === `user:${u.id}`}
                          onChange={(e) => handleRoleChange(u.id, e.target.value)}
                        >
                          <option value="reader">{t("Độc giả")}</option>
                          <option value="author">{t("Tác giả")}</option>
                          <option value="admin">{t("Quản trị viên")}</option>
                        </select>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

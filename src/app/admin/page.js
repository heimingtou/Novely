import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { getCurrentUser } from "@/server/auth/dal";
import { adminRequest } from "@/server/services/admin";
import AdminDashboard from "@/components/admin/AdminDashboard";
import "@/components/admin/admin.css";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Quản trị & Thống kê | Novely",
  description: "Bảng điều khiển quản trị, kiểm duyệt nội dung và thống kê hệ thống Novely.",
};

export default async function AdminPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/auth?next=/admin");
  }

  if (user.role !== "admin") {
    return (
      <main className="admin-denied-shell">
        <div className="admin-denied-card">
          <div className="admin-denied-icon" aria-hidden="true">
            <ShieldAlert size={30} />
          </div>
          <h1>403 · Không có quyền truy cập</h1>
          <p>Khu vực này chỉ dành cho tài khoản quản trị viên (admin).</p>
          <Link href="/" className="admin-btn-primary">Về trang chủ</Link>
        </div>
      </main>
    );
  }

  let initialError = "";
  let overview = null;
  let reports = { data: [], meta: { page: 1, total: 0, totalPages: 0 } };
  let novels = { data: [], meta: { page: 1, total: 0, totalPages: 0 } };
  let users = { data: [], meta: { page: 1, total: 0, totalPages: 0 } };
  let systemStatus = null;

  try {
    const [ov, rp, nv, us, sys] = await Promise.all([
      adminRequest("overview", null, { days: 30 }),
      adminRequest("listReports", null, { status: "all", page: 1, limit: 20 }),
      adminRequest("listNovels", null, { published: "all", q: "", page: 1, limit: 20 }),
      adminRequest("listUsers", null, { role: "all", q: "", page: 1, limit: 20 }),
      adminRequest("systemStatus"),
    ]);
    overview = ov;
    reports = rp;
    novels = nv;
    users = us;
    systemStatus = sys;
  } catch (error) {
    initialError = error?.message || "Không thể kết nối tới module quản trị trên máy chủ.";
  }

  return (
    <AdminDashboard
      accountId={user.id}
      initialError={initialError}
      initialOverview={overview}
      initialReports={reports}
      initialNovels={novels}
      initialUsers={users}
      initialSystemStatus={systemStatus}
    />
  );
}

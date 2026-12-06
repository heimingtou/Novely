import Link from "next/link";

export const metadata = {
  title: "Chính sách bảo mật | Novely",
  description: "Thông tin về cách Novely thu thập và bảo vệ dữ liệu người dùng.",
};

export default function PrivacyPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-12 space-y-6">
      <div className="rounded-2xl border border-border bg-card p-8 shadow-sm space-y-5">
        <h1 className="text-3xl font-bold">Chính sách bảo mật Novely</h1>
        <p className="text-sm opacity-75">Cập nhật cho phiên bản đồ án môn học IE104.</p>

        <section className="space-y-2 text-sm leading-7">
          <h2 className="text-lg font-semibold">1. Thông tin lưu trữ</h2>
          <p>
            Novely lưu trữ thông tin tài khoản (tên người dùng, email, mật khẩu đã băm an toàn), hồ sơ cá nhân, tủ sách, tiến độ đọc và hoạt động diễn đàn trên cơ sở dữ liệu PostgreSQL để đồng bộ giữa các phiên đăng nhập.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-7">
          <h2 className="text-lg font-semibold">2. Quyền riêng tư dữ liệu cá nhân</h2>
          <p>
            Email, số điện thoại, ngày sinh và giới tính chỉ hiển thị với chính chủ tài khoản. Phiên đăng nhập sử dụng cookie httpOnly ký JWT nhằm hạn chế truy cập trái phép.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-7">
          <h2 className="text-lg font-semibold">3. Dữ liệu lưu trên trình duyệt</h2>
          <p>
            Cài đặt giao diện (Sáng/Tối, ngôn ngữ), tùy chỉnh đọc sách, trích đoạn cá nhân (My Clipping) và tủ sách của khách chưa đăng nhập được lưu cục bộ trên trình duyệt của bạn.
          </p>
        </section>

        <div className="flex flex-wrap gap-4 pt-2 text-sm font-semibold text-primary">
          <Link href="/auth" className="hover:underline">Quay lại Đăng nhập / Đăng ký</Link>
          <Link href="/" className="hover:underline">Về Trang chủ</Link>
        </div>
      </div>
    </main>
  );
}

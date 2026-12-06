import Link from "next/link";

export const metadata = {
  title: "Điều khoản sử dụng | Novely",
  description: "Quy định và điều khoản sử dụng nền tảng đọc và sáng tác truyện Novely.",
};

export default function TermsPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-12 space-y-6">
      <div className="rounded-2xl border border-border bg-card p-8 shadow-sm space-y-5">
        <h1 className="text-3xl font-bold">Điều khoản sử dụng Novely</h1>
        <p className="text-sm opacity-75">Cập nhật cho phiên bản đồ án môn học IE104.</p>

        <section className="space-y-2 text-sm leading-7">
          <h2 className="text-lg font-semibold">1. Tài khoản và nội dung người dùng</h2>
          <p>
            Người dùng chịu trách nhiệm bảo mật thông tin đăng nhập và toàn bộ nội dung truyện, bình luận, đánh giá hoặc bài viết diễn đàn do mình đăng tải trên Novely.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-7">
          <h2 className="text-lg font-semibold">2. Quy tắc cộng đồng</h2>
          <p>
            Không đăng tải nội dung vi phạm pháp luật, sao chép trái phép bản quyền hoặc ngôn từ công kích. Khi thảo luận tình tiết quan trọng trong Diễn đàn, vui lòng đánh dấu cảnh báo spoiler.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-7">
          <h2 className="text-lg font-semibold">3. Quyền quản trị</h2>
          <p>
            Ban quản trị có quyền ẩn hoặc gỡ bỏ các bài viết, bình luận vi phạm tiêu chuẩn cộng đồng sau khi tiếp nhận báo cáo.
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

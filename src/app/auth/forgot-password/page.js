"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, MailCheck } from "lucide-react";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);

  function handleSubmit(event) {
    event.preventDefault();
    if (!email.trim()) return;
    setSubmitted(true);
  }

  return (
    <main className="mx-auto w-full max-w-md px-6 py-14">
      <div className="rounded-2xl border border-border bg-card p-7 shadow-sm">
        <Link href="/auth" className="mb-5 inline-flex items-center gap-2 text-sm text-primary hover:underline">
          <ArrowLeft size={16} /> Quay lại đăng nhập
        </Link>
        <h1 className="text-2xl font-bold">Quên mật khẩu</h1>
        <p className="mt-2 text-sm opacity-75">
          Nhập địa chỉ email đã đăng ký tài khoản Novely để nhận hướng dẫn đặt lại mật khẩu.
        </p>

        {submitted ? (
          <div role="status" className="mt-6 rounded-xl border border-border bg-background p-4 text-sm space-y-2">
            <p className="flex items-center gap-2 font-semibold text-primary">
              <MailCheck size={18} /> Đã ghi nhận yêu cầu
            </p>
            <p className="opacity-80">
              Hệ thống gửi email khôi phục tự động đang được cấu hình cho môi trường đồ án. Nếu bạn cần cấp lại mật khẩu tài khoản thử nghiệm, vui lòng liên hệ quản trị viên hoặc tạo tài khoản mới tại trang Đăng ký.
            </p>
            <Link href="/auth" className="inline-block pt-2 font-semibold text-primary hover:underline">
              Về trang Đăng nhập
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="reset-email" className="mb-1.5 block text-sm font-medium">
                Địa chỉ Email
              </label>
              <input
                id="reset-email"
                name="email"
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@example.com"
                className="w-full rounded-lg border border-border bg-background px-3.5 py-2.5 text-sm outline-none focus:border-primary"
              />
            </div>
            <button
              type="submit"
              className="w-full cursor-pointer rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
            >
              Gửi yêu cầu khôi phục
            </button>
          </form>
        )}
      </div>
    </main>
  );
}

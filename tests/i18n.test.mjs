import test from "node:test";
import assert from "node:assert/strict";
import { createTranslator, english, vietnamese } from "../src/lib/i18n/messages.mjs";
import { FORUM_CATEGORIES } from "../src/data/forum.mjs";
import { WRITER_GENRES } from "../src/lib/writer-model.mjs";

test("nhãn biên tập có đủ hai ngôn ngữ và không còn tên tính năng pha trộn", () => {
  for (const key of Object.keys(vietnamese)) assert.ok(english[key], `Missing English: ${key}`);
  const vi = createTranslator("vi");
  assert.equal(vi("profile"), "Hồ sơ");
  assert.equal(vi("My Clipping"), "Trích đoạn của tôi");
  assert.equal(vi("Mua gói Vip"), "Nâng cấp VIP");
  for (const category of FORUM_CATEGORIES) {
    assert.ok(english[category.name]);
    assert.ok(vietnamese[category.name]);
    assert.ok(english[category.description]);
  }
  for (const genre of WRITER_GENRES) assert.ok(english[genre], `Missing English genre: ${genre}`);
});

test("mẫu động giữ nguyên nội dung chèn vào và thông báo có thể đổi ngôn ngữ", () => {
  const en = createTranslator("en"), vi = createTranslator("vi");
  assert.equal(en("Chương {0}: {1}", [3, "Cuốn sách {0} <script>"]), "Chapter 3: Cuốn sách {0} <script>");
  assert.equal(en("Một câu chuyện tự viết"), "Một câu chuyện tự viết");
  assert.equal(en(vi("Đã lưu ghi chú cá nhân.")), "Personal note saved.");
  assert.equal(vi(en("Đã lưu ghi chú cá nhân.")), "Đã lưu ghi chú cá nhân.");
});

test("nhãn khu vực tác giả có bản dịch cho cả hai ngôn ngữ", () => {
  const en = createTranslator("en");
  const vi = createTranslator("vi");

  assert.equal(en("Thống kê"), "Statistics");
  assert.equal(en("Xóa "), "Delete ");
  assert.equal(en("Câu truyện của bạn"), "Your story");
  assert.equal(en("Xem trước"), "Preview");
  assert.equal(vi("Thống kê"), "Thống kê");
  assert.equal(vi("Xóa "), "Xóa ");
  assert.equal(vi("Câu truyện của bạn"), "Câu truyện của bạn");
  assert.equal(vi("Xem trước"), "Xem trước");
});

test("nhãn thư viện có bản dịch và giữ nguyên giá trị động", () => {
  const en = createTranslator("en");
  const vi = createTranslator("vi");

  assert.equal(en("Thư viện của bạn"), "Your library");
  assert.equal(en("Đã đọc: Chương {0}/{1}", [3, 12]), "Read: Chapter 3/12");
  assert.equal(en("Tiên Hiệp"), "Xianxia");
  assert.equal(en("Hành Động"), "Action");
  assert.equal(vi("Thư viện của bạn"), "Thư viện của bạn");
  assert.equal(vi("Xem chi tiết"), "Xem chi tiết");
});

test("Điều khoản và chính sách bảo mật có bản dịch tiếng Anh", () => {
  const en = createTranslator("en");

  assert.equal(en("Điều khoản sử dụng Novely"), "Novely terms of use");
  assert.equal(en("2. Quy tắc cộng đồng"), "2. Community rules");
  assert.equal(en("Quay lại Đăng nhập / Đăng ký"), "Back to sign in / sign up");
  assert.equal(en("Chính sách bảo mật Novely"), "Novely privacy policy");
  assert.equal(en("1. Thông tin lưu trữ"), "1. Stored information");
  assert.equal(en("Về Trang chủ"), "Back to home");
});

test("nhãn đăng nhập có bản dịch tiếng Anh và tiếng Việt", () => {
  const en = createTranslator("en");
  const vi = createTranslator("vi");

  assert.equal(en("Chào mừng trở lại"), "Welcome back");
  assert.equal(en("Email hoặc tên đăng nhập"), "Email or username");
  assert.equal(en("Quên mật khẩu?"), "Forgot password?");
  assert.equal(en("Ghi nhớ đăng nhập"), "Remember me");
  assert.equal(en("Đăng ký thành công! Vui lòng đăng nhập."), "Sign-up successful! Please sign in.");
  assert.equal(en("Mật khẩu tối đa 72 byte UTF-8."), "Password must not exceed 72 UTF-8 bytes.");
  assert.equal(en("Đăng nhập bằng Google đang được phát triển. Vui lòng sử dụng Email hoặc tên đăng nhập."), "Google sign-in is coming soon. Please use your email or username.");
  assert.equal(en("Đăng nhập hoặc đăng ký | Novely"), "Sign in or sign up | Novely");
  assert.equal(vi("Quên mật khẩu?"), "Quên mật khẩu?");
  assert.equal(vi("Đăng nhập"), "Đăng nhập");
});

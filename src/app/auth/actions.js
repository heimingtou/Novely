"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authUserRequest } from "@/server/backend-auth-user";
import { ApiError } from "@/server/http";

// Chỉ cho chuyển hướng về đường dẫn nội bộ (chống open redirect: ?next=https://site-xau.com).
function safeNext(value) {
  const next = typeof value === "string" ? value : "";
  return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/auth") ? next : "/";
}

const loginSchema = z.object({
  identifier: z.string().trim().min(1, "Vui lòng nhập email hoặc tên đăng nhập.").max(255),
  password: z.string().min(1, "Vui lòng nhập mật khẩu.").max(200),
});

const registerSchema = z.object({
  username: z.string().trim()
    .min(3, "Tên đăng nhập cần ít nhất 3 ký tự.")
    .max(50, "Tên đăng nhập tối đa 50 ký tự.")
    .regex(/^[a-zA-Z0-9_.]+$/, "Tên đăng nhập chỉ gồm chữ không dấu, số, dấu chấm và gạch dưới."),
  email: z.string().trim().toLowerCase().max(255).email("Địa chỉ email không hợp lệ."),
  password: z.string().min(6, "Mật khẩu cần ít nhất 6 ký tự.").max(200, "Mật khẩu quá dài.").refine(value => new TextEncoder().encode(value).length <= 72, "Mật khẩu tối đa 72 byte UTF-8."),
  confirmPassword: z.string(),
  agreeTerms: z.literal("on", { message: "Vui lòng đồng ý với điều khoản sử dụng của Novely!" }),
}).refine((data) => data.password === data.confirmPassword, { message: "Mật khẩu xác nhận không khớp!", path: ["confirmPassword"] });

const firstIssue = (result) => result.error.issues[0]?.message ?? "Dữ liệu không hợp lệ.";


export async function login(_prevState, formData) {
  const parsed = loginSchema.safeParse({identifier:formData.get("identifier"), password:formData.get("password")});
  if (!parsed.success) return {error:firstIssue(parsed)};
  try { await authUserRequest("/auth/login", {method:"POST", session:false, mirrorCookie:true, body:{...parsed.data,rememberMe:formData.get("rememberMe")==="on"}}); }
  catch(error) { return {error:error instanceof ApiError ? error.message : "Không thể đăng nhập lúc này, vui lòng thử lại."}; }
  revalidatePath("/", "layout"); redirect(safeNext(formData.get("next")));
}
export async function register(_prevState, formData) {
  const parsed=registerSchema.safeParse(Object.fromEntries(["username","email","password","confirmPassword","agreeTerms"].map(k=>[k,formData.get(k)??undefined])));
  if(!parsed.success)return {error:firstIssue(parsed)};
  try { await authUserRequest("/auth/register",{method:"POST",session:false,mirrorCookie:true,body:{...parsed.data,agreeTerms:true}}); }
  catch(error){return {error:error instanceof ApiError ? error.message : "Không thể tạo tài khoản lúc này, vui lòng thử lại."};}
  revalidatePath("/","layout"); redirect(safeNext(formData.get("next")));
}
export async function logout() {
  await authUserRequest("/auth/logout",{method:"POST",mirrorCookie:true});
  revalidatePath("/","layout");
}

import { redirect } from "next/navigation";
import AuthForm from "@/components/auth/AuthForm";
import { getCurrentUser } from "@/server/auth/dal";
import { GOOGLE_AUTH_ERRORS, safeNext } from "@/server/auth/google";
import { getServerI18n } from "@/lib/i18n/server";

export async function generateMetadata() {
  const { t } = await getServerI18n();
  return { title: t("Đăng nhập hoặc đăng ký | Novely") };
}

export default async function AuthPage({ searchParams }) {
  const params = await searchParams;
  const next = safeNext(params.next);
  // Đã đăng nhập thì không cần ở trang này nữa.
  if (await getCurrentUser()) redirect(next);
  const initialError = typeof params.error === "string" ? (GOOGLE_AUTH_ERRORS[params.error] ?? "") : "";
  return <AuthForm next={next} initialError={initialError} />;
}

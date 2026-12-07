import { NextResponse } from "next/server";
import {
  GOOGLE_OAUTH_CALLBACK_PATH,
  GOOGLE_OAUTH_COOKIE,
  GOOGLE_OAUTH_TTL_SECONDS,
  authErrorRedirectUrl,
  createGoogleAuthRequest,
  getGoogleOAuthConfig,
  resolveGoogleOrigin,
  safeNext,
} from "@/server/auth/google";

export async function GET(request) {
  const next = safeNext(request.nextUrl.searchParams.get("next"));
  const fallbackOrigin = request.nextUrl.origin;
  const oauth = getGoogleOAuthConfig();
  if (!oauth) {
    return NextResponse.redirect(authErrorRedirectUrl(fallbackOrigin, "google_unconfigured", next), {
      headers: { "Cache-Control": "no-store" },
    });
  }
  const origin = resolveGoogleOrigin(request);
  if (!origin) {
    return NextResponse.redirect(authErrorRedirectUrl(fallbackOrigin, "origin_denied", next), {
      headers: { "Cache-Control": "no-store" },
    });
  }
  const { url, cookieValue } = createGoogleAuthRequest({ clientId: oauth.clientId, origin, next });
  const response = NextResponse.redirect(url, { headers: { "Cache-Control": "no-store" } });
  response.cookies.set(GOOGLE_OAUTH_COOKIE, cookieValue, {
    httpOnly: true,
    secure: origin.startsWith("https:"),
    sameSite: "lax",
    path: GOOGLE_OAUTH_CALLBACK_PATH,
    maxAge: GOOGLE_OAUTH_TTL_SECONDS,
  });
  return response;
}

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { authUserRequest } from "@/server/backend-auth-user";
import {
  GOOGLE_OAUTH_CALLBACK_PATH,
  GOOGLE_OAUTH_COOKIE,
  authErrorRedirectUrl,
  getGoogleOAuthConfig,
  mapGoogleErrorCode,
  parseGoogleStateCookie,
  resolveGoogleOrigin,
  safeNext,
  verifyGoogleState,
} from "@/server/auth/google";

export async function GET(request) {
  const cookieStore = await cookies();
  const stored = parseGoogleStateCookie(cookieStore.get(GOOGLE_OAUTH_COOKIE)?.value);
  const next = stored?.next ?? "/";
  const origin = resolveGoogleOrigin(request);
  const redirectOrigin = origin ?? request.nextUrl.origin;

  const clearOAuthCookie = () => {
    cookieStore.set(GOOGLE_OAUTH_COOKIE, "", {
      httpOnly: true,
      secure: redirectOrigin.startsWith("https:"),
      sameSite: "lax",
      path: GOOGLE_OAUTH_CALLBACK_PATH,
      maxAge: 0,
    });
  };
  const fail = (errorCode) => {
    clearOAuthCookie();
    return NextResponse.redirect(authErrorRedirectUrl(redirectOrigin, errorCode, next), {
      headers: { "Cache-Control": "no-store" },
    });
  };

  if (!origin) return fail("origin_denied");
  const providerError = request.nextUrl.searchParams.get("error");
  if (providerError) return fail(providerError === "access_denied" ? "google_cancelled" : "google_failed");

  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  if (!code || !stored || !verifyGoogleState(stored.state, state)) return fail("google_state_invalid");

  const oauth = getGoogleOAuthConfig();
  if (!oauth) return fail("google_unconfigured");

  let tokenData;
  try {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: oauth.clientId,
        client_secret: oauth.clientSecret,
        redirect_uri: `${origin}${GOOGLE_OAUTH_CALLBACK_PATH}`,
        grant_type: "authorization_code",
        code_verifier: stored.verifier,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (!tokenResponse.ok) return fail("google_failed");
    tokenData = await tokenResponse.json();
  } catch {
    return fail("google_failed");
  }
  if (typeof tokenData?.id_token !== "string" || !tokenData.id_token) return fail("google_failed");

  try {
    await authUserRequest("/auth/google", {
      method: "POST",
      session: false,
      mirrorCookie: true,
      origin,
      body: { idToken: tokenData.id_token },
    });
  } catch (error) {
    return fail(mapGoogleErrorCode(error));
  }

  clearOAuthCookie();
  revalidatePath("/", "layout");
  return NextResponse.redirect(new URL(safeNext(next), origin), {
    headers: { "Cache-Control": "no-store" },
  });
}

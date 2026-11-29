import { SESSION_COOKIE } from "./token.js";

// Shared by Auth and User reads. Ambiguous/malformed cookies never identify a viewer.
export function sessionCookie(request) {
  const values = (request.headers.cookie ?? "").split(";").map((part) => part.trim())
    .filter((part) => part.split("=", 1)[0] === SESSION_COOKIE);
  if (values.length !== 1) return undefined;
  try { return decodeURIComponent(values[0].slice(SESSION_COOKIE.length + 1)); }
  catch { return undefined; }
}

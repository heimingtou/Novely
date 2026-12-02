import "server-only";
import { authUserRequest } from "@/server/backend-auth-user";
import { badRequest } from "@/server/http";

function novelPath(value) {
  if (!/^[a-z0-9-]+$/.test(String(value))) throw badRequest("Slug không hợp lệ");
  return `/novels/${encodeURIComponent(value)}/chapters`;
}

export async function listChapters(novelIdOrSlug) {
  return authUserRequest(novelPath(novelIdOrSlug), { session: false });
}

export async function getChapter(novelIdOrSlug, chapterNumber) {
  if (!/^[1-9]\d*$/.test(String(chapterNumber))) throw badRequest("chapterNumber phải là số nguyên dương");
  return authUserRequest(`${novelPath(novelIdOrSlug)}/${encodeURIComponent(chapterNumber)}`, { session: false });
}

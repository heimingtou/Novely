import "server-only";
import { authUserRequest } from "@/server/backend-auth-user";
import { notFound } from "@/server/http";
import { listGenres } from "./genres";

export const COVER_MAX_BYTES = 750 * 1024;

export function slugify(value) {
  return value.replace(/\u0111/g, "d").replace(/\u0110/g, "D").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "truyen";
}

// Keep legacy signatures. Express obtains the actor/role from the real session,
// never from the user argument or multipart fields supplied by a caller.
function idSegment(value, message) {
  if (!/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || Number(value) > 2147483647) {
    throw notFound(message);
  }
  return String(value);
}
const novelPath = (id) => `/writer/novels/${idSegment(id, "Không tìm thấy truyện")}`;
const chapterPath = (novelId, chapterId) => `${novelPath(novelId)}/chapters/${idSegment(chapterId, "Không tìm thấy chương")}`;

function novelForm({ title, description, genreIds, status, coverFile }) {
  const body = new FormData();
  body.set("title", title);
  body.set("description", description);
  body.set("status", status ?? "ongoing");
  for (const id of genreIds) body.append("genre", String(id));
  if (coverFile) body.set("cover", coverFile);
  return body;
}

export async function listGenreOptions() {
  return (await listGenres()).filter(g => Number.isSafeInteger(g.genre_id) && g.genre_id > 0);
}
export async function listMyNovels(_user) { return authUserRequest("/writer/novels"); }
export async function getMyNovel(_user, novelId) { return authUserRequest(novelPath(novelId)); }
export async function getMyChapter(_user, novelId, chapterId) { return authUserRequest(chapterPath(novelId, chapterId)); }
export async function getNovelStatistics(_user, novelId) { return authUserRequest(`${novelPath(novelId)}/statistics`); }

export async function createNovel(_user, data) {
  const result = await authUserRequest("/writer/novels", { method: "POST", body: novelForm(data) });
  return result.novelId;
}

export async function updateNovel(_user, novelId, data) {
  await authUserRequest(novelPath(novelId), { method: "PUT", body: novelForm(data) });
}

export async function deleteNovel(_user, novelId) {
  await authUserRequest(novelPath(novelId), { method: "DELETE" });
}

export async function saveChapter(_user, novelId, chapterId, { title, content, publish }) {
  const editing = chapterId !== null && chapterId !== undefined;
  const result = await authUserRequest(editing ? chapterPath(novelId, chapterId) : `${novelPath(novelId)}/chapters`, {
    method: editing ? "PUT" : "POST", body: { title, content, intent: publish ? "publish" : "draft" },
  });
  return result.chapterId;
}

export async function deleteChapter(_user, novelId, chapterId) {
  await authUserRequest(chapterPath(novelId, chapterId), { method: "DELETE" });
}

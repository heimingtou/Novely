import "server-only";
import { cache } from "react";
import { authUserRequest } from "@/server/backend-auth-user";
import { ApiError } from "@/server/http";
import { toCard, toParagraphs } from "@/server/presenters";
import { getChapter, listChapters } from "./chapters";
import { listNovels, toSearchSlug } from "./novels";
import { listGenres } from "./genres";

export async function getHomeSections() {
  return authUserRequest("/catalog/home", { session: false });
}

export async function getGenrePage(slugOrName) {
  const value = decodeURIComponent(slugOrName).trim().toLocaleLowerCase("vi");
  const genres = await listGenres();
  const genre = genres.find((g) => g.slug === value || g.name.toLocaleLowerCase("vi") === value);
  if (!genre) return { genre: null, novels: [] };
  const { items } = await listNovels({ from: 0, to: 99, genre: genre.slug, sort: "popular" });
  return { genre, novels: items.map(toCard) };
}

export async function searchNovels(q, { limit = 50 } = {}) {
  const query = String(q ?? "").trim().slice(0, 100);
  const pageSize = Math.max(1, Math.min(50, Number(limit) || 50));
  if (!query) {
    const { items } = await listNovels({ from: 0, to: pageSize - 1, sort: "popular" });
    return { items: items.map(toCard), matchedBy: null, authorName: null };
  }

  const normalizedSlug = toSearchSlug(query);
  const { items: titleMatches } = await listNovels({
    from: 0,
    to: pageSize - 1,
    q: query,
    slugQuery: normalizedSlug,
    sort: "title",
  });
  if (titleMatches.length) {
    return { items: titleMatches.map(toCard), matchedBy: "title", authorName: null };
  }

  // Only search public usernames after the title/slug search returned nothing.
  // Usernames are the author names shown in the public catalog.
  const authorTerms = normalizedSlug.split("-").filter(Boolean);
  if (!authorTerms.length) return { items: [], matchedBy: null, authorName: null };
  const { items: authorNovels, authors = [] } = await listNovels({
    from: 0,
    to: pageSize - 1,
    authorQuery: normalizedSlug,
    sort: "popular",
  });
  return {
    items: authorNovels.map(toCard),
    matchedBy: authorNovels.length ? "author" : null,
    authorName: authorNovels.length ? authors.map((author) => author.username).join(", ") : null,
  };
}

const isMissing = (error) => error instanceof ApiError && (error.status === 404 || error.status === 400);

export const getNovelDetail = cache(async (idOrSlug) => {
  if (!/^[a-z0-9-]+$/.test(String(idOrSlug))) return null;
  try {
    return await authUserRequest(`/catalog/novels/${encodeURIComponent(idOrSlug)}`, { session: false });
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
});

export const getReaderData = cache(async (idOrSlug, chapterNumber) => {
  if (!/^[1-9]\d*$/.test(String(chapterNumber))) return null;
  const novel = await getNovelDetail(idOrSlug);
  if (!novel) return null;
  let chapter;
  try {
    chapter = await getChapter(idOrSlug, Number(chapterNumber));
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  const summary = novel.chapters.find((item) => item.number === chapter.chapter_number);
  const chapters = await listChapters(idOrSlug);
  return { novel, chapter: { ...summary, paragraphs: toParagraphs(chapter.content) },
    novelId: chapter.novel.novel_id, chapterId: chapter.chapter_id,
    chapterIds: Object.fromEntries(chapters.map(item => [item.chapter_number, item.chapter_id])) };
});

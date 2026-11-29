export const FALLBACK_COVER = "/CardStory.jpg";
const dates = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });
export const formatDate = (value) => value ? dates.format(new Date(value)) : "";
export function number(value = 0) {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error("Counter exceeds legacy DTO range.");
  return n;
}
export function publicNovel(row) {
  const { reviews: _reviews, bookshelf_count: _count, ...novel } = row;
  if (novel.interact_novel) novel.interact_novel = { view: number(novel.interact_novel.view) };
  return novel;
}
export function formatCount(value = 0) {
  const n = number(value);
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
  return String(n);
}
export const average = (reviews) => reviews?.length ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length : 0;
export function toCard(novel) {
  return { id: novel.slug, title: novel.title, description: novel.description ?? "",
    likes: formatCount(novel.interact_novel?.view ?? 0), hearts: formatCount(novel.count_like),
    genres: novel.genres.map(g => g.name).join(", "), coverImage: novel.cover_url || FALLBACK_COVER,
    badges: { full: novel.status === "completed", age18: novel.upper18, vip: novel.vip } };
}
export function toChapterSummary(chapter, now) {
  return { number: chapter.chapter_number, title: chapter.title.replace(/^Chương\s+\d+\s*:\s*/i, ""),
    date: formatDate(chapter.published_at), isNew: Boolean(chapter.published_at && now - new Date(chapter.published_at).getTime() < 3 * 864e5) };
}
export function toDetail(novel, chapters, reviews, now) {
  return { id: novel.slug, title: novel.title, author: novel.author?.username ?? "", authorId: novel.author?.user_id ?? null,
    description: novel.description ?? "", coverImage: novel.cover_url || FALLBACK_COVER,
    tags: novel.genres.map(g => g.name), status: novel.status,
    rating: reviews.length ? Math.round(average(reviews) * 10) / 10 : null, reviewCount: reviews.length,
    views: formatCount(novel.interact_novel?.view ?? 0), likes: formatCount(novel.count_like),
    chapters: chapters.map(c => toChapterSummary(c, now)) };
}
export function shuffle(items, seed) {
  const result = [...items]; let state = seed;
  for (let i = result.length - 1; i > 0; i--) {
    state = (state * 1664525 + 1013904223) % 2 ** 32;
    const j = state % (i + 1); [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

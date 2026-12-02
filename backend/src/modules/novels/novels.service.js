import { ApiError } from "../../shared/errors/api-error.js";
import { novelLocator } from "./novel-input.js";
import { publicNovel, toCard, toDetail, shuffle, average } from "./novel-presenters.js";

export function createNovelsService({ repository, now = () => Date.now() }) {
  async function novel(idOrSlug) {
    const row = await repository.novel(novelLocator(idOrSlug));
    if (!row) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy truyện");
    return publicNovel(row);
  }
  return {
    genres: () => repository.genres(), novel,
    async chapters(idOrSlug) { return repository.chapters((await novel(idOrSlug)).novel_id); },
    async chapter(idOrSlug, chapterNumber) {
      const parent = await novel(idOrSlug), chapter = await repository.chapter(parent.novel_id, chapterNumber);
      if (!chapter) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy chương");
      return { ...chapter, paragraphs: chapter.content.split(/\n\s*\n/).map(p=>p.trim()).filter(Boolean),
        novel: { novel_id:parent.novel_id,title:parent.title,slug:parent.slug } };
    },
    async list(input) {
      const { items, total, authors } = await repository.list(input);
      return { data: items.map(publicNovel), meta: { page: input.page, limit: input.limit, total, totalPages: Math.ceil(total / input.limit),
        ...(authors ? { authors } : {}) } };
    },
    async detail(idOrSlug) {
      const item = await novel(idOrSlug);
      const [chapters, reviews] = await Promise.all([repository.chapters(item.novel_id), repository.ratings(item.novel_id)]);
      return toDetail(item, chapters, reviews, now());
    },
    async home() {
      const novels = await repository.home(), today = Math.floor(now() / 864e5);
      const top = (compare) => [...novels].sort(compare).slice(0, 15);
      const allGenres = [...new Map(novels.flatMap(n => n.genres).map(g => [g.slug, g])).values()];
      const mood = allGenres.length ? shuffle(allGenres, today + 7)[0] : null;
      return [
        { key: "trending", title: "Trending", items: top((a,b) => Number(b.interact_novel?.view ?? 0) - Number(a.interact_novel?.view ?? 0)) },
        { key: "for-you", title: "For you", items: shuffle(novels, today).slice(0, 15) },
        { key: "top-rated", title: "Top rated", items: top((a,b) => average(b.reviews) - average(a.reviews) || b.reviews.length - a.reviews.length) },
        { key: "most-followed", title: "Most Followed", items: top((a,b) => b.bookshelf_count - a.bookshelf_count) },
        { key: "mood", title: "Mood Discovery", items: mood ? novels.filter(n => n.genres.some(g => g.slug === mood.slug)).slice(0,15) : [] },
        { key: "latest", title: "Newly updated", items: top((a,b) => (b.last_chapter_at ? new Date(b.last_chapter_at).getTime() : 0) - (a.last_chapter_at ? new Date(a.last_chapter_at).getTime() : 0)) },
        { key: "surprise", title: "Surprise", items: shuffle(novels,today+13).slice(0,15) },
      ].map(section => ({ ...section, items: section.items.map(toCard) }));
    },
  };
}

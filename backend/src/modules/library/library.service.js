import { createTransactionRunner } from "../../database/transaction.js";
import { setActorContext } from "../../database/actor-context.js";
import { ApiError } from "../../shared/errors/api-error.js";
import { libraryRepository } from "./library.repository.js";
const missing = () => new ApiError(404, "NOT_FOUND", "Không tìm thấy truyện hoặc chương.");
const conflict = () => new ApiError(409, "PROGRESS_CONFLICT", "Tiến độ đã thay đổi trên phiên khác. Hãy tải lại trước khi lưu.");
function novelDTO(row) {
  return { novelId: row.novel_id, slug: row.slug, title: row.title, author: { id: row.author_id, username: row.author_name },
    coverUrl: row.cover_url || "/CardStory.jpg", genres: row.genres, publishedChapterCount: row.count_chapter, detailHref: `/novels/${row.slug}` };
}
const shelfDTO = row => ({ novel: novelDTO(row), readingStatus: row.reading_status, savedAt: row.saved_at, updatedAt: row.updated_at });
function progressDTO(row) {
  const canResume = Boolean(row.resumable && row.chapter_id !== null);
  return { novelId: row.novel_id, chapterId: row.chapter_id, chapterNumber: canResume ? row.chapter_number : null,
    progress: row.progress_percent, scrollPosition: row.scroll_position, lastReadAt: row.version, version: row.version, canResume,
    resumeHref: canResume ? `/novels/${row.slug}/chapters/${row.chapter_number}` : null };
}
export function createLibraryService({ getClient, repository: r = libraryRepository }) {
  const transaction = createTransactionRunner({ getClient });
  async function run(actor, mutate, work) {
    let completed = false;
    try {
      return await transaction(async tx => {
        await setActorContext(tx, actor.id);
        if (!await r.actor(tx, actor.id)) throw new ApiError(401, "UNAUTHORIZED", "Bạn cần đăng nhập.");
        const result = await work(tx); completed = true; return result;
      });
    } catch (error) {
      if (mutate && completed) throw new ApiError(503, "COMMIT_OUTCOME_UNKNOWN", "Chưa xác định được kết quả thao tác. Hãy tải lại trang trước khi thử lại.");
      throw error;
    }
  }
  return {
    async list(actor, input, shelf) { return run(actor, false, async tx => {
      const { rows, total } = await r.list(tx, actor.id, input, shelf);
      return { data: rows.map(row => shelf ? shelfDTO(row) : { novel: novelDTO(row), position: progressDTO(row) }),
        meta: { page: input.page, limit: input.limit, total, totalPages: Math.ceil(total / input.limit) } };
    }); },
    async shelf(actor, id) { return run(actor, false, async tx => { const row = await r.shelf(tx, actor.id, id); return { saved: Boolean(row), item: row ? shelfDTO(row) : null }; }); },
    async save(actor, id, input, patch = false) { return run(actor, true, async tx => {
      if (!await r.novel(tx, id)) throw missing();
      if (patch) { if (!await r.shelf(tx, actor.id, id)) throw missing(); await r.status(tx, actor.id, id, input.readingStatus); }
      else await r.save(tx, actor.id, id, input.readingStatus);
      return shelfDTO(await r.shelf(tx, actor.id, id));
    }); },
    async removeShelf(actor, id) { return run(actor, true, async tx => { await r.removeShelf(tx, actor.id, id); return { ok: true }; }); },
    async progress(actor, id) { return run(actor, false, async tx => { const row = await r.progress(tx, actor.id, id); return row ? progressDTO(row) : null; }); },
    async writeProgress(actor, id, input) { return run(actor, true, async tx => {
      if (!await r.novel(tx, id) || (input.chapterId !== null && !await r.chapter(tx, id, input.chapterId))) throw missing();
      const current = await r.current(tx, actor.id, id);
      if ((current?.version ?? null) !== input.expectedVersion) throw conflict();
      await r.writeProgress(tx, actor.id, id, input, Boolean(current));
      return progressDTO(await r.progress(tx, actor.id, id));
    }); },
    async removeProgress(actor, id, input) { return run(actor, true, async tx => {
      const current = await r.current(tx, actor.id, id);
      if (current && current.version !== input.expectedVersion) throw conflict();
      await r.removeProgress(tx, actor.id, id); return { ok: true };
    }); },
    async clear(actor) { return run(actor, true, async tx => ({ ok: true, deletedCount: await r.clear(tx, actor.id) })); },
  };
}

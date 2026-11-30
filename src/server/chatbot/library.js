import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { assertNoDbError } from "@/server/http";

const MAX_NOVEL_SCAN = 100;
const MAX_NOVEL_CONTEXT = 4;
const MAX_CHAPTER_SCAN = 40;
const MAX_CHAPTER_CONTEXT = 8;
const MAX_CHAPTERS_PER_NOVEL = 2;
const MAX_EXCERPT_LENGTH = 1400;

const STOP_WORDS = new Set(`
  va và la là cua của co có cho trong mot một nhung những cac các nguoi người minh mình
  ban bạn toi tôi duoc được hay nao nào gi gì nay này do đó kia the thế sao thi thì da đã
  den đến duoi dưới tren trên khi luc lúc ve về voi với tai tại can cần muon muốn nho nhớ
  doc đọc tim tìm truyen truyện sach sách chuong chương doan đoạn nhan nhân vat vật cau câu
  chuyen chuyện giup giúp goi gợi y ý nhan nhân nhận chiec chiếc
`.trim().split(/\s+/));
const CHAPTER_STOP_WORDS = new Set(`
  và là của có cho trong một những các người mình bạn tôi được hay nào gì này đó kia thế sao
  thì đã đến dưới trên khi lúc về với tại cần muốn đọc tìm truyện sách chương đoạn câu chuyện
  giúp gợi ý nhân vật nhận chiếc
`.trim().split(/\s+/));

const fold = (value = "") => value
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/đ/g, "d")
  .replace(/Đ/g, "D")
  .toLocaleLowerCase("vi");

function uniqueWords(value) {
  const words = value.normalize("NFC").toLocaleLowerCase("vi").match(/[\p{L}\p{N}]{3,}/gu) || [];
  return [...new Set(words)]
    .filter((word) => !STOP_WORDS.has(word));
}

function chapterSearchTerms(value) {
  const words = value.normalize("NFC").toLocaleLowerCase("vi").match(/[\p{L}\p{N}]{3,}/gu) || [];
  const unique = new Map();
  for (const word of words) {
    if (!CHAPTER_STOP_WORDS.has(word) && !unique.has(word)) unique.set(word, word);
  }
  return [...unique.values()];
}

function searchPhrases(value) {
  const words = value.normalize("NFC").toLocaleLowerCase("vi").match(/[\p{L}\p{N}]{3,}/gu) || [];
  const phrases = [];
  for (let index = 0; index < words.length - 1; index += 1) {
    const pair = words.slice(index, index + 2);
    if (pair.every((word) => !STOP_WORDS.has(word))) phrases.push(pair.join(" "));
    const triple = words.slice(index, index + 3);
    if (triple.length === 3 && triple.every((word) => !STOP_WORDS.has(word))) phrases.push(triple.join(" "));
  }
  return [...new Set(phrases)];
}

function normalizeNovel(novel, { includeDescription = false, includeGenreDescriptions = false } = {}) {
  return {
    novelId: novel.novel_id,
    title: novel.title,
    slug: novel.slug,
    author: novel.author?.username || "Chưa cập nhật",
    genres: (novel.genres || []).map((genre) => ({
      name: genre.name,
      slug: genre.slug,
      ...(includeGenreDescriptions && genre.description
        ? { description: genre.description.slice(0, 500) }
        : {}),
    })).filter((genre) => genre.name),
    ...(includeDescription && novel.description
      ? { description: novel.description.slice(0, 900) }
      : {}),
    status: novel.status,
  };
}

function scoreNovel(novel, words, phrases = [], { useNovelDescription = false, useGenreDescriptions = false } = {}) {
  const fields = [
    { text: novel.title, weight: 5 },
    { text: (novel.genres || []).map((genre) => genre.name).join(" "), weight: 5 },
    { text: novel.author?.username, weight: 2 },
    ...(useNovelDescription ? [{ text: novel.description, weight: 1 }] : []),
    ...(useGenreDescriptions
      ? [{ text: (novel.genres || []).map((genre) => genre.description || "").join(" "), weight: 3 }]
      : []),
  ];
  let score = 0;

  for (const word of words) {
    for (const field of fields) {
      if (fold(field.text).includes(fold(word))) score += field.weight;
    }
  }
  for (const phrase of phrases) {
    if (fold(novel.title).includes(fold(phrase))) score += 8;
    if (useNovelDescription && fold(novel.description).includes(fold(phrase))) score += 8;
    if (fold((novel.genres || []).map((genre) => genre.name).join(" ")).includes(fold(phrase))) score += 4;
    if (useGenreDescriptions && fold((novel.genres || []).map((genre) => genre.description || "").join(" ")).includes(fold(phrase))) score += 6;
  }
  return score;
}

async function fetchPublishedNovels({ includeDescription = false, includeGenreDescriptions = false, genreIds = [] } = {}) {
  const descriptionColumn = includeDescription ? "description, " : "";
  const genreDescriptionColumn = includeGenreDescriptions ? ", description" : "";
  const genreIdColumn = genreIds.length ? "genre_id, " : "";
  const genreJoin = genreIds.length ? "genres!inner" : "genres";
  let query = createAdminClient()
    .from("novels")
    .select(`novel_id, title, slug, ${descriptionColumn}status, author:users!fk_novels_author(username), ${genreJoin}(${genreIdColumn}name, slug${genreDescriptionColumn})`)
    .eq("published", true)
    .order("last_chapter_at", { ascending: false, nullsFirst: false });
  if (genreIds.length) query = query.in("genres.genre_id", genreIds);
  const { data, error } = await query.limit(MAX_NOVEL_SCAN);
  if (error && includeGenreDescriptions && (error.code === "42703" || error.code === "PGRST204")) {
    const columnError = new Error(error.message);
    columnError.code = error.code;
    throw columnError;
  }
  assertNoDbError(error);
  return data || [];
}

function recommendationIntent(message) {
  const text = fold(message);
  const asksForSuggestions = /\b(goi y|de xuat|tim|muon doc|the loai|tac gia|truyen nao|sach nao|tua nao)\b/.test(text);
  const mentionsBooks = /\b(truyen|sach|tieu thuyet|novel|the loai|tac gia)\b/.test(text);
  return asksForSuggestions && mentionsBooks;
}

function plotDescriptionIntent(message) {
  const text = fold(message);
  return /\b(cot truyen|noi dung|tinh tiet|nhan vat|mo ta|cau chuyen|truyen giong|giong nhu|tuong tu|similar|plot)\b/.test(text);
}

function genreDescriptionIntent(message) {
  const text = fold(message);
  return /\b(the loai|genre|dong truyen|dong sach|kieu truyen|gu doc|khong khi|chu de)\b/.test(text);
}

function chapterIntent(message) {
  const text = fold(message);
  const asksForChapterNumber = /\b(chuong|chapter)\b/.test(text) && /\b(nao|may|so)\b/.test(text);
  if (asksForChapterNumber) return true;
  if (recommendationIntent(message)) return false;
  if (/\b(goi y|de xuat|recommend)\b/.test(text)) return false;
  if (message.trim().length >= 32 && /\b(nho|doc den|tim lai|trong truyen|truyen nao co|cau chuyen|tinh tiet|doan nao|phan nao)\b/.test(text)) return true;
  if (/\b(chuong|doan|canh|tinh tiet)\b/.test(text)) return true;
  if (message.trim().length < 32) return false;
  return /\b(nho|doc den|tim lai|trong truyen|truyen nao co|cau chuyen|doan nao|phan nao)\b/.test(text);
}

export function getLibraryIntent(message) {
  const findChapters = chapterIntent(message);
  const recommendNovels = !findChapters && recommendationIntent(message);
  const useNovelDescription = recommendNovels && plotDescriptionIntent(message);
  const useGenreDescriptions = recommendNovels && !useNovelDescription && genreDescriptionIntent(message);
  return {
    findChapters,
    recommendNovels,
    useNovelDescription,
    useGenreDescriptions,
  };
}

export async function fetchGenreCatalog() {
  const { data, error } = await createAdminClient()
    .from("genres")
    .select("genre_id, name, slug, description")
    .limit(100);
  assertNoDbError(error);
  return (data || []).map((genre) => ({
    genreId: genre.genre_id,
    name: genre.name,
    slug: genre.slug,
    description: (genre.description || "").slice(0, 500),
  }));
}

export function matchGenreNames(message, genres) {
  const normalizedMessage = ` ${fold(message).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  return (genres || []).filter((genre) => {
    const terms = [genre.name, genre.slug?.replaceAll("-", " ")].filter(Boolean);
    return terms.some((term) => {
      const normalizedTerm = ` ${fold(term).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
      return normalizedTerm.trim().length >= 3 && normalizedMessage.includes(normalizedTerm);
    });
  }).map((genre) => genre.genreId);
}

export async function findRecommendedNovels(message, { useNovelDescription = false, useGenreDescriptions = false, genreIds = [] } = {}) {
  let includeGenreDescriptions = useGenreDescriptions;
  let data;
  try {
    data = await fetchPublishedNovels({ includeDescription: useNovelDescription, includeGenreDescriptions, genreIds });
  } catch (error) {
    const missingGenreDescription = error?.code === "42703"
      || (error?.code === "PGRST204" && /genres.*description|description.*genres/i.test(error.message || ""));
    if (!includeGenreDescriptions || !missingGenreDescription) throw error;
    // Keep genre recommendations available while the nullable schema migration
    // is pending; genre descriptions enter context after PostgREST sees the column.
    includeGenreDescriptions = false;
    data = await fetchPublishedNovels({ includeDescription: useNovelDescription, genreIds });
  }
  const words = uniqueWords(message);
  const phrases = searchPhrases(message);
  const ranked = [...data]
    .map((novel) => ({ novel, score: scoreNovel(novel, words, phrases, { useNovelDescription, useGenreDescriptions: includeGenreDescriptions }) }))
    .sort((left, right) => right.score - left.score);

  // Use only the fields selected for this intent. The bounded query contributes
  // at most four novels to the model context.
  const selected = (ranked.some((item) => item.score > 0)
    ? ranked.filter((item) => item.score > 0)
    : ranked
  ).slice(0, MAX_NOVEL_CONTEXT);

  return selected.map(({ novel, score }) => ({
    ...normalizeNovel(novel, { includeDescription: useNovelDescription, includeGenreDescriptions }),
    relevanceScore: score,
  }));
}

function getChapterAndNovel(row) {
  const chapter = Array.isArray(row.chapter) ? row.chapter[0] : row.chapter;
  if (!chapter) return null;
  const novel = Array.isArray(chapter.novel) ? chapter.novel[0] : chapter.novel;
  if (!novel) return null;
  return { chapter, novel };
}

function findRelevantExcerpt(content, words) {
  const normalizedContent = content.normalize("NFC");
  const searchableContent = normalizedContent.toLocaleLowerCase("vi");
  const starts = words
    .flatMap((word) => {
      const position = searchableContent.indexOf(word);
      return position >= 0 ? [Math.max(0, position - 220)] : [];
    });
  let best = { score: 0, matchedTerms: [], excerpt: "" };

  for (const start of starts) {
    const end = Math.min(normalizedContent.length, start + MAX_EXCERPT_LENGTH);
    const window = searchableContent.slice(start, end);
    const matchedTerms = words.filter((word) => window.includes(word));
    if (matchedTerms.length > best.score) {
      const excerpt = normalizedContent.slice(start, end).trim();
      best = {
        score: matchedTerms.length,
        matchedTerms,
        excerpt: `${start > 0 ? "…" : ""}${excerpt}${end < normalizedContent.length ? "…" : ""}`,
      };
    }
  }
  return best;
}

export async function findMatchingChapters(message) {
  const novelWords = uniqueWords(message);
  const novelPhrases = searchPhrases(message);
  const rankedNovels = (await fetchPublishedNovels())
    .map((novel) => ({ novel, score: scoreNovel(novel, novelWords, novelPhrases) }))
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, MAX_NOVEL_CONTEXT);
  const candidateNovelIds = rankedNovels.map(({ novel }) => novel.novel_id);
  const novelTitleWords = new Set(rankedNovels.flatMap(({ novel }) => uniqueWords(novel.title).map(fold)));
  const words = chapterSearchTerms(message)
    .filter((word) => [...word].length >= 3 && !novelTitleWords.has(fold(word)))
    .sort((left, right) => right.length - left.length)
    .slice(0, 5);
  if (words.length === 0) return { novels: [], chapters: [] };

  // `words` contains only letters and digits, so user text cannot add PostgREST filter syntax.
  const contentFilters = words.map((word) => `content.ilike.%${word}%`).join(",");
  const supabase = createAdminClient();
  const queryNovelChapters = async (novelId) => {
    let query = supabase
      .from("chapter_contents")
      .select(`content, chapter:chapters!inner(
        chapter_number, title, status,
        novel:novels!inner(
          novel_id, title, slug, status, published,
          author:users!fk_novels_author(username), genres(name, slug)
        )
      )`)
      .eq("chapter.status", "published")
      .eq("chapter.novel.published", true);
    if (novelId !== null) query = query.eq("chapter.novel_id", novelId);
    const { data, error } = await query.or(contentFilters).limit(MAX_CHAPTER_SCAN);
    assertNoDbError(error);
    return data || [];
  };

  // Search each of at most four metadata matches separately so one long novel cannot
  // consume the chapter limit before another strong candidate is examined.
  const chapterGroups = candidateNovelIds.length
    ? await Promise.all(candidateNovelIds.map((novelId) => queryNovelChapters(novelId)))
    : [await queryNovelChapters(null)];
  const data = chapterGroups.flat();

  const matches = (data || []).flatMap((row) => {
    const joined = getChapterAndNovel(row);
    if (!joined) return [];
    const { chapter, novel } = joined;
    const content = row.content || "";
    const excerptMatch = findRelevantExcerpt(content, words);
    const normalizedContent = content.normalize("NFC").toLocaleLowerCase("vi");
    const matchedTerms = words.filter((word) => normalizedContent.includes(word));
    return [{
      novel: normalizeNovel(novel),
      chapterNumber: chapter.chapter_number,
      chapterTitle: chapter.title,
      score: matchedTerms.length,
      matchedTerms,
      excerptMatchedTerms: excerptMatch.matchedTerms,
      excerpt: excerptMatch.excerpt,
    }];
  })
    .filter((match) => match.score >= Math.max(1, Math.ceil(words.length * 0.6)))
    .sort((left, right) => right.score - left.score);

  const novels = [];
  const chapters = [];
  const novelIds = new Set();
  const perNovel = new Map();

  for (const match of matches) {
    const chapterCount = perNovel.get(match.novel.novelId) || 0;
    if (chapterCount >= MAX_CHAPTERS_PER_NOVEL) continue;
    if (!novelIds.has(match.novel.novelId)) {
      if (novels.length >= MAX_NOVEL_CONTEXT) continue;
      novels.push({ novelId: match.novel.novelId, title: match.novel.title, slug: match.novel.slug });
      novelIds.add(match.novel.novelId);
    }
    perNovel.set(match.novel.novelId, chapterCount + 1);
    chapters.push({
      novelId: match.novel.novelId,
      novelTitle: match.novel.title,
      chapterNumber: match.chapterNumber,
      chapterTitle: match.chapterTitle,
      matchedTerms: match.matchedTerms,
      excerpt: match.excerpt,
    });
    if (chapters.length >= MAX_CHAPTER_CONTEXT) break;
  }

  return { novels, chapters };
}

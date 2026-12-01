// Shared input rules only. Authorization always comes from the server session.
export function socialId(value) {
  if (!Number.isSafeInteger(value) || value < 1 || value > 2147483647) throw new Error("ID không hợp lệ.");
  return String(value);
}
export function commentId(value) {
  if (typeof value !== "string" || !/^[1-9]\d{0,18}$/.test(value) || BigInt(value) > 9223372036854775807n) throw new Error("ID bình luận không hợp lệ.");
  return value;
}
export function commentText(value) {
  if (typeof value !== "string" || !value.trim()) throw new Error("Vui lòng nhập nội dung bình luận.");
  const content = value.trim();
  if ([...content].length > 1500) throw new Error("Bình luận tối đa 1.500 ký tự.");
  return content;
}
export function reviewInput(value) {
  if (!value || !Number.isInteger(value.rating) || value.rating < 1 || value.rating > 5) throw new Error("Điểm đánh giá phải từ 1 đến 5.");
  if (value.content != null && typeof value.content !== "string") throw new Error("Nội dung đánh giá không hợp lệ.");
  const content = value.content?.trim() || null;
  if (content && [...content].length > 3000) throw new Error("Đánh giá tối đa 3.000 ký tự.");
  return { rating: value.rating, content };
}

export async function socialResult(work) {
  try { return await work(); }
  catch { return { ok: false, status: 503, code: "BACKEND_UNAVAILABLE", error: "Chưa xác định được kết quả. Hãy tải lại trang trước khi thử lại." }; }
}
// A request-generation/one-mutation guard, without caching account data.
export function socialBoundary(accountId, target) {
  let active = false, generation = 0, lease = null;
  const valid = () => active;
  async function read(work) {
    if (!active) return null;
    const current = generation;
    const result = await socialResult(work);
    return active && generation === current ? result : null;
  }
  return {
    accountId, target, valid, read,
    activate() { active = true; generation++; },
    invalidate() { active = false; generation++; lease = null; },
    async mutate(work) {
      if (!active || lease) return null;
      const current = lease = Symbol();
      try { return await read(work); }
      finally { if (lease === current) lease = null; }
    },
  };
}


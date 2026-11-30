import { z } from "zod";
import { ApiError } from "../../shared/errors/api-error.js";
export const statuses = ["plan_to_read", "reading", "completed", "dropped"];
const status = z.enum(statuses, { error: "Trạng thái đọc không hợp lệ." }).nullable();
const version = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/);
export const inputs = {
  empty: z.object({}).strict().optional(),
  save: z.object({ readingStatus: status.optional() }).strict(),
  status: z.object({ readingStatus: status }).strict(),
  progress: z.object({ chapterId: z.number().int().positive().max(2147483647).nullable(),
    progress: z.number({ error: "Tiến độ đọc phải từ 0 đến 1." }).min(0, "Tiến độ đọc phải từ 0 đến 1.").max(1, "Tiến độ đọc phải từ 0 đến 1."),
    scrollPosition: z.number({error:"Vị trí cuộn phải là số nguyên không âm."}).int({error:"Vị trí cuộn phải là số nguyên không âm."})
      .min(0,"Vị trí cuộn phải là số nguyên không âm.").max(2147483647,"Vị trí cuộn vượt giới hạn cho phép."), expectedVersion: version.nullable() }).strict()
    .refine(v => v.chapterId !== null || (v.progress === 0 && v.scrollPosition === 0), { message: "Vị trí không có chương phải bắt đầu từ 0." }),
  remove: z.object({ expectedVersion: version }).strict(),
};
export function parse(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) throw new ApiError(400, "VALIDATION_ERROR", result.error.issues[0].message);
  return result.data;
}
export function paging(query, shelf = false) {
  const schema = z.object({ page: z.coerce.number().int().min(1).max(2147483647).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20), q: z.string().trim().max(100).default(""),
    ...(shelf ? { readingStatus: z.enum([...statuses, "unknown"]).optional() } : {}) }).strict();
  return parse(schema, query);
}

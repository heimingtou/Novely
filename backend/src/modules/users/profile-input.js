import { z } from "zod";
import { finished } from "node:stream/promises";
import { ApiError } from "../../shared/errors/api-error.js";
import { GENDERS, PHONE_PATTERN, normalizeFacebookLink, validBirthday } from "./profile-model.mjs";

export const PROFILE_MAX_BYTES = 3 * 1024 * 1024;
const optional = (schema) => z.union([z.literal(""), schema]).default("");
const schema = z.object({
  username: z.string().trim().min(3, "Username cần ít nhất 3 ký tự.").max(50, "Username tối đa 50 ký tự.")
    .regex(/^[a-zA-Z0-9_.]+$/, "Username chỉ gồm chữ không dấu, số, dấu chấm và gạch dưới."),
  email: z.string().trim().toLowerCase().max(255).email("Địa chỉ email không hợp lệ!"),
  bio: z.string().trim().max(300, "Giới thiệu tối đa 300 ký tự.").default(""),
  birthday: optional(z.string().refine((value) => validBirthday(value), "Ngày sinh không hợp lệ!")),
  gender: optional(z.enum(GENDERS.map((gender) => gender.value))),
  phone: optional(z.string().trim().regex(PHONE_PATTERN, "Số điện thoại phải có 9–14 chữ số!")),
  facebook: z.string().trim().max(500).default(""),
});

export async function readProfileInput(request) {
  const rejectLarge = async () => {
    // As with Express body-parser, discard without buffering before returning 413.
    // Closing a socket with an unread upload can reset it before clients see JSON.
    const drained = finished(request, { cleanup: true });
    request.resume();
    try { await drained; } catch { /* Body already aborted; no data is retained. */ }
    throw new ApiError(413, "PAYLOAD_TOO_LARGE", "Nội dung yêu cầu vượt quá giới hạn 3 MiB.");
  };
  if (Number(request.headers["content-length"]) > PROFILE_MAX_BYTES) return rejectLarge();
  let size = 0;
  const chunks = [];
  // A bounded body is buffered BEFORE native formData parses multipart. Do not let
  // an oversized stream destroy the socket before the JSON 413 can be returned.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > PROFILE_MAX_BYTES) break;
    chunks.push(chunk);
  }
  if (size > PROFILE_MAX_BYTES) return rejectLarge();
  const bytes = Buffer.concat(chunks, size);
  const type = request.headers["content-type"] ?? "";
  let fields, avatar;
  if (/^application\/json(?:;|$)/i.test(type)) {
    try { fields = JSON.parse(bytes.toString("utf8")); }
    catch { throw new ApiError(400, "INVALID_JSON", "Nội dung JSON không hợp lệ."); }
    avatar = fields?.avatar;
  } else if (/^multipart\/form-data(?:;|$)/i.test(type)) {
    let form;
    try { form = await new Request("http://localhost/", { method: "POST", headers: { "content-type": type }, body: bytes }).formData(); }
    catch { throw new ApiError(400, "INVALID_MULTIPART", "Dữ liệu tải lên không hợp lệ."); }
    fields = {};
    for (const key of new Set(form.keys())) {
      if (form.getAll(key).length !== 1) throw new ApiError(400, "VALIDATION_ERROR", "Trường dữ liệu bị trùng.");
      // Only schema fields are copied; never assign arbitrary object keys.
      if (Object.hasOwn(schema.shape, key)) fields[key] = form.get(key);
    }
    avatar = form.get("avatar");
  } else { throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Chỉ hỗ trợ JSON hoặc multipart/form-data."); }
  if (avatar != null && avatar !== "" && !(avatar instanceof File)) {
    throw new ApiError(400, "BAD_FILE", "Chỉ hỗ trợ ảnh PNG, JPG hoặc WebP.");
  }
  // Next FormData uses get(key) ?? "" for every field. Keep its firstIssue messages
  // and whitelist, including when a JSON caller omits a field.
  const values = fields && typeof fields === "object" && !Array.isArray(fields)
    ? Object.fromEntries(Object.keys(schema.shape).map((key) => [key, fields[key] ?? ""])) : fields;
  const parsed = schema.safeParse(values);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", parsed.error.issues[0].message);
  const facebook = normalizeFacebookLink(parsed.data.facebook);
  if (facebook === null) throw new ApiError(400, "VALIDATION_ERROR",
    "Link Facebook không hợp lệ. Hãy dùng facebook.com/tennguoidung hoặc một link hồ sơ Facebook.");
  return { ...parsed.data, facebook, avatar: avatar instanceof File && avatar.size > 0 ? avatar : null };
}

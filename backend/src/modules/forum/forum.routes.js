import { Router } from "express";
import { z } from "zod";
import { createAuthRepository } from "../auth/auth.repository.js";
import { createAuthService } from "../auth/auth.service.js";
import { createSessionTokens } from "../auth/token.js";
import { sessionCookie } from "../auth/session.js";
import { ApiError } from "../../shared/errors/api-error.js";
import { createForumService } from "./forum.service.js";

const boundedText = (max, label = "Nội dung") => z.string()
  .transform((s) => s.trim())
  .refine((s) => [...s].length >= 1 && [...s].length <= max, `${label} phải có từ 1 đến ${max} ký tự.`);

const bigintId = z.string()
  .regex(/^[1-9]\d*$/, "Mã định danh không hợp lệ.")
  .refine((s) => /^[1-9]\d*$/.test(s) && s.length <= 19 && BigInt(s) <= 9223372036854775807n, "Mã định danh không hợp lệ.");

const novelIdSchema = z.number().int().min(1).max(2147483647);
const categorySlugSchema = z.string().trim().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Chủ đề không hợp lệ.").max(64);
const empty = z.object({}).strict();

const parse = (schema, value) => {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError(400, "VALIDATION_ERROR", result.error.issues[0].message);
  return result.data;
};

const listPostsQuery = z.object({
  sort: z.enum(["trending", "latest"]).default("trending"),
  category: z.string().trim().max(64).optional().transform((v) => v || "all")
    .refine((v) => v === "all" || /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v), "Chủ đề không hợp lệ."),
  q: z.string().trim().refine((s) => [...s].length <= 100, "Từ khóa tối đa 100 ký tự.").optional().default(""),
  saved: z.enum(["0", "1", "true", "false"]).optional().transform((v) => v === "1" || v === "true"),
  page: z.coerce.number().int().min(1).max(2147483647).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

const listCommentsQuery = z.object({
  page: z.coerce.number().int().min(1).max(2147483647).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  parentId: bigintId.optional(),
}).strict();

const postBodySchema = z.object({
  category: categorySlugSchema,
  novelId: novelIdSchema.nullable().optional().default(null),
  title: boundedText(150, "Tiêu đề"),
  content: boundedText(5000, "Nội dung"),
  spoiler: z.boolean().optional().default(false),
}).strict();

const createCommentSchema = z.object({
  content: boundedText(2000, "Bình luận"),
  parentId: bigintId.nullable().optional().default(null),
  spoiler: z.boolean().optional().default(false),
}).strict();

const reactionBodySchema = z.object({
  reactionType: z.enum(["like", "love", "wow"]).optional().default("like"),
}).strict();

const reportBodySchema = z.object({
  reason: boundedText(2000, "Lý do báo cáo"),
}).strict();

export function createForumRouter({ getClient, config = {} } = {}) {
  const router = Router();
  const service = createForumService({ getClient });
  const auth = createAuthService({
    repository: createAuthRepository({ getClient }),
    tokens: createSessionTokens({ secret: config.authSecret }),
  });

  router.use(async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.vary("Cookie");
    if (!config.forumEnabled) {
      throw new ApiError(503, "FORUM_NOT_ENABLED", "Diễn đàn chưa được kích hoạt.");
    }
    if (req.method !== "GET" && !config.corsOrigins?.includes(req.get("Origin"))) {
      throw new ApiError(403, "ORIGIN_DENIED", "Origin không được phép truy cập API.");
    }
    const guestView = req.method === "POST" && /^\/posts\/[^/]+\/views\/?$/.test(req.path);
    req.forumActor = await auth.me(sessionCookie(req));
    if (req.method !== "GET" && !guestView && !req.forumActor) {
      throw new ApiError(401, "UNAUTHORIZED", "Bạn cần đăng nhập.");
    }
    next();
  });

  router.get("/categories", async (req, res) => {
    parse(empty, req.query);
    res.json({ data: await service(req.forumActor, "categories", []) });
  });

  router.get("/posts", async (req, res) => {
    const q = parse(listPostsQuery, req.query);
    if (q.saved && !req.forumActor) {
      throw new ApiError(401, "UNAUTHORIZED", "Bạn cần đăng nhập để xem bài viết đã lưu.");
    }
    res.json(await service(req.forumActor, "posts", [
      "list", null, q.category, null, null, null, null, q.sort, q.q || null, q.saved, q.page, q.limit,
    ]));
  });

  router.post("/posts", async (req, res) => {
    parse(empty, req.query);
    const b = parse(postBodySchema, req.body);
    res.status(201).json({
      data: await service(req.forumActor, "posts", [
        "create", null, b.category, b.novelId, b.title, b.content, b.spoiler, "trending", null, false, 1, 20,
      ], true),
    });
  });

  router.get("/posts/:id", async (req, res) => {
    parse(empty, req.query);
    const id = parse(bigintId, req.params.id);
    res.json({
      data: await service(req.forumActor, "posts", [
        "detail", id, null, null, null, null, null, "trending", null, false, 1, 20,
      ]),
    });
  });

  router.patch("/posts/:id", async (req, res) => {
    parse(empty, req.query);
    const id = parse(bigintId, req.params.id);
    const b = parse(postBodySchema, req.body);
    res.json({
      data: await service(req.forumActor, "posts", [
        "edit", id, b.category, b.novelId, b.title, b.content, b.spoiler, "trending", null, false, 1, 20,
      ], true),
    });
  });

  router.delete("/posts/:id", async (req, res) => {
    parse(empty, req.query);
    parse(empty, req.body ?? {});
    const id = parse(bigintId, req.params.id);
    res.json({
      data: await service(req.forumActor, "posts", [
        "delete", id, null, null, null, null, null, "trending", null, false, 1, 20,
      ], true),
    });
  });

  router.get("/posts/:id/comments", async (req, res) => {
    const id = parse(bigintId, req.params.id);
    const q = parse(listCommentsQuery, req.query);
    res.json(await service(req.forumActor, "comments", [
      "list", id, null, q.parentId ?? null, null, q.page, q.limit,
    ]));
  });

  router.post("/posts/:id/comments", async (req, res) => {
    parse(empty, req.query);
    const id = parse(bigintId, req.params.id);
    const b = parse(createCommentSchema, req.body);
    res.status(201).json({
      data: await service(req.forumActor, "comments", [
        "create", id, b.content, b.parentId, b.spoiler, 1, 20,
      ], true),
    });
  });

  router.delete("/comments/:id", async (req, res) => {
    parse(empty, req.query);
    parse(empty, req.body ?? {});
    const id = parse(bigintId, req.params.id);
    res.json({
      data: await service(req.forumActor, "comments", [
        "delete", id, null, null, null, 1, 20,
      ], true),
    });
  });

  router.put("/posts/:id/reaction", async (req, res) => {
    parse(empty, req.query);
    const id = parse(bigintId, req.params.id);
    const b = parse(reactionBodySchema, req.body ?? {});
    res.json({ data: await service(req.forumActor, "reaction", [id, "put", b.reactionType], true) });
  });

  router.delete("/posts/:id/reaction", async (req, res) => {
    parse(empty, req.query);
    parse(empty, req.body ?? {});
    const id = parse(bigintId, req.params.id);
    res.json({ data: await service(req.forumActor, "reaction", [id, "delete", null], true) });
  });

  router.put("/posts/:id/save", async (req, res) => {
    parse(empty, req.query);
    parse(empty, req.body ?? {});
    const id = parse(bigintId, req.params.id);
    res.json({ data: await service(req.forumActor, "save", [id, "put"], true) });
  });

  router.delete("/posts/:id/save", async (req, res) => {
    parse(empty, req.query);
    parse(empty, req.body ?? {});
    const id = parse(bigintId, req.params.id);
    res.json({ data: await service(req.forumActor, "save", [id, "delete"], true) });
  });

  router.post("/posts/:id/views", async (req, res) => {
    parse(empty, req.query);
    parse(empty, req.body ?? {});
    const id = parse(bigintId, req.params.id);
    res.json({ data: await service(req.forumActor, "view", [id], true) });
  });

  router.post("/posts/:id/reports", async (req, res) => {
    parse(empty, req.query);
    const id = parse(bigintId, req.params.id);
    const b = parse(reportBodySchema, req.body);
    res.status(201).json({ data: await service(req.forumActor, "report", [id, b.reason], true) });
  });

  return router;
}

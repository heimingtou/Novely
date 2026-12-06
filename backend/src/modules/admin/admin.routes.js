import { Router } from "express";
import { z } from "zod";
import { createAuthRepository } from "../auth/auth.repository.js";
import { createAuthService } from "../auth/auth.service.js";
import { createSessionTokens } from "../auth/token.js";
import { sessionCookie } from "../auth/session.js";
import { positiveId } from "../novels/novel-input.js";
import { ApiError } from "../../shared/errors/api-error.js";
import { createAdminService } from "./admin.service.js";

const bigintId = z.string()
  .regex(/^[1-9]\d*$/, "Mã báo cáo không hợp lệ.")
  .refine((s) => /^[1-9]\d*$/.test(s) && s.length <= 19 && BigInt(s) <= 9223372036854775807n, "Mã báo cáo không hợp lệ.");

const empty = z.object({}).strict();

const parse = (schema, value) => {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError(400, "VALIDATION_ERROR", result.error.issues[0].message);
  return result.data;
};

const overviewQuerySchema = z.object({
  days: z.coerce.number().int().min(7).max(90).default(30),
}).strict();

const usersQuerySchema = z.object({
  q: z.string().trim().refine((s) => [...s].length <= 100, "Từ khóa tối đa 100 ký tự.").optional().default(""),
  role: z.enum(["all", "reader", "author", "admin"]).default("all"),
  page: z.coerce.number().int().min(1).max(2147483647).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

const novelsQuerySchema = z.object({
  q: z.string().trim().refine((s) => [...s].length <= 100, "Từ khóa tối đa 100 ký tự.").optional().default(""),
  published: z.enum(["all", "true", "false"]).default("all"),
  page: z.coerce.number().int().min(1).max(2147483647).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

const reportsQuerySchema = z.object({
  status: z.enum(["all", "pending", "resolved", "dismissed"]).default("all"),
  page: z.coerce.number().int().min(1).max(2147483647).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

const updateRoleSchema = z.object({
  role: z.enum(["reader", "author", "admin"]),
}).strict();

const moderateNovelSchema = z.object({
  action: z.enum(["publish", "unpublish"]),
}).strict();

const resolveReportSchema = z.object({
  status: z.enum(["resolved", "dismissed"]),
  hidePost: z.boolean().optional().default(false),
}).strict();

export function createAdminRouter({ getClient, config = {} } = {}) {
  const router = Router();
  const service = createAdminService({ getClient });
  const auth = createAuthService({
    repository: createAuthRepository({ getClient }),
    tokens: createSessionTokens({ secret: config.authSecret }),
  });

  router.use(async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.vary("Cookie");
    if (!config.adminEnabled) {
      throw new ApiError(503, "ADMIN_NOT_ENABLED", "Quản trị và thống kê chưa được kích hoạt.");
    }
    if (req.method !== "GET" && !config.corsOrigins?.includes(req.get("Origin"))) {
      throw new ApiError(403, "ORIGIN_DENIED", "Origin không được phép truy cập API.");
    }
    const actor = await auth.me(sessionCookie(req));
    if (!actor) throw new ApiError(401, "UNAUTHORIZED", "Bạn cần đăng nhập.");
    if (actor.role !== "admin") throw new ApiError(403, "FORBIDDEN", "Chỉ quản trị viên mới có quyền truy cập.");
    req.adminActor = actor;
    next();
  });

  router.get("/analytics/overview", async (req, res) => {
    const query = parse(overviewQuerySchema, req.query);
    res.json({ data: await service(req.adminActor, "overview", [query.days]) });
  });

  router.get("/users", async (req, res) => {
    const query = parse(usersQuerySchema, req.query);
    res.json(await service(req.adminActor, "usersList", [query.q, query.role, query.page, query.limit]));
  });

  router.patch("/users/:userId/role", async (req, res) => {
    const targetId = positiveId(req.params.userId);
    const body = parse(updateRoleSchema, req.body);
    parse(empty, req.query);
    res.json({ data: await service(req.adminActor, "userRole", [targetId, body.role], true) });
  });

  router.get("/novels", async (req, res) => {
    const query = parse(novelsQuerySchema, req.query);
    res.json(await service(req.adminActor, "novelsList", [query.q, query.published, query.page, query.limit]));
  });

  router.patch("/novels/:novelId/moderation", async (req, res) => {
    const novelId = positiveId(req.params.novelId);
    const body = parse(moderateNovelSchema, req.body);
    parse(empty, req.query);
    res.json({ data: await service(req.adminActor, "novelModeration", [novelId, body.action], true) });
  });

  router.get("/reports", async (req, res) => {
    const query = parse(reportsQuerySchema, req.query);
    res.json(await service(req.adminActor, "reports", ["list", null, query.status, false, query.page, query.limit]));
  });

  router.patch("/reports/:reportId", async (req, res) => {
    const reportId = parse(bigintId, req.params.reportId);
    const body = parse(resolveReportSchema, req.body);
    parse(empty, req.query);
    res.json({ data: await service(req.adminActor, "reports", ["resolve", reportId, body.status, body.hidePost, 1, 20], true) });
  });

  router.get("/system/status", async (req, res) => {
    parse(empty, req.query);
    res.json({
      data: {
        databaseProfile: config.databaseProfile ?? "local",
        modules: {
          libraryPrivacy: Boolean(config.libraryPrivacy),
          socialEnabled: Boolean(config.socialEnabled),
          notificationsEnabled: Boolean(config.notificationsEnabled),
          forumEnabled: Boolean(config.forumEnabled),
          adminEnabled: Boolean(config.adminEnabled),
        },
        uptimeSeconds: Math.floor(process.uptime()),
        nodeVersion: process.version,
      },
    });
  });

  return router;
}

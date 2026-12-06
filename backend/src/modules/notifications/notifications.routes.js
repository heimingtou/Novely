import { Router } from "express";
import { z } from "zod";
import { createAuthRepository } from "../auth/auth.repository.js";
import { createAuthService } from "../auth/auth.service.js";
import { createSessionTokens } from "../auth/token.js";
import { sessionCookie } from "../auth/session.js";
import { ApiError } from "../../shared/errors/api-error.js";
import { createNotificationsService } from "./notifications.service.js";

const bigintId = z.string()
  .regex(/^[1-9]\d*$/, "Mã thông báo không hợp lệ.")
  .refine((s) => /^[1-9]\d*$/.test(s) && s.length <= 19 && BigInt(s) <= 9223372036854775807n, "Mã thông báo không hợp lệ.");

const empty = z.object({}).strict();

const listQuerySchema = z.object({
  unreadOnly: z.enum(["0", "1", "true", "false"]).optional().transform((v) => v === "1" || v === "true"),
  page: z.coerce.number().int().min(1).max(2147483647).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

const parse = (schema, value) => {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError(400, "VALIDATION_ERROR", result.error.issues[0].message);
  return result.data;
};

export function createNotificationsRouter({ getClient, config = {} } = {}) {
  const router = Router();
  const service = createNotificationsService({ getClient });
  const auth = createAuthService({
    repository: createAuthRepository({ getClient }),
    tokens: createSessionTokens({ secret: config.authSecret }),
  });

  router.use(async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.vary("Cookie");
    if (!config.notificationsEnabled) {
      throw new ApiError(503, "NOTIFICATIONS_NOT_ENABLED", "Thông báo chưa được kích hoạt.");
    }
    if (req.method !== "GET" && !config.corsOrigins?.includes(req.get("Origin"))) {
      throw new ApiError(403, "ORIGIN_DENIED", "Origin không được phép truy cập API.");
    }
    req.notifyActor = await auth.me(sessionCookie(req));
    if (!req.notifyActor) {
      throw new ApiError(401, "UNAUTHORIZED", "Bạn cần đăng nhập.");
    }
    next();
  });

  router.get("/", async (req, res) => {
    const query = parse(listQuerySchema, req.query);
    res.json(await service(req.notifyActor, "list", [query.unreadOnly, query.page, query.limit]));
  });

  router.patch("/:id/read", async (req, res) => {
    const id = parse(bigintId, req.params.id);
    parse(empty, req.body ?? {});
    parse(empty, req.query);
    res.json({ data: await service(req.notifyActor, "read", ["mark_one", id], true) });
  });

  router.post("/read-all", async (req, res) => {
    parse(empty, req.body ?? {});
    parse(empty, req.query);
    res.json({ data: await service(req.notifyActor, "read", ["mark_all", null], true) });
  });

  router.delete("/:id", async (req, res) => {
    const id = parse(bigintId, req.params.id);
    parse(empty, req.body ?? {});
    parse(empty, req.query);
    res.json({ data: await service(req.notifyActor, "read", ["delete", id], true) });
  });

  return router;
}

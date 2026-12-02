import { Router } from "express";
import { createAuthRepository } from "../auth/auth.repository.js";
import { createAuthService } from "../auth/auth.service.js";
import { createSessionTokens } from "../auth/token.js";
import { sessionCookie } from "../auth/session.js";
import { ApiError } from "../../shared/errors/api-error.js";
import { positiveId } from "../novels/novel-input.js";
import { createLibraryService } from "./library.service.js";
import { parse, inputs, paging } from "./library.validation.js";
export function createLibraryRouter({ getClient, config = {} } = {}) {
  const router = Router();
  const auth = createAuthService({ repository: createAuthRepository({ getClient }), tokens: createSessionTokens({ secret: config.authSecret }) });
  const service = createLibraryService({ getClient });
  router.use(async (request, response, next) => {
    response.set("Cache-Control", "no-store"); response.vary("Cookie");
    if (!config.libraryPrivacy) throw new ApiError(503, "LIBRARY_NOT_ENABLED", "Library chưa được kích hoạt.");
    if (request.method !== "GET" && !config.corsOrigins?.includes(request.get("Origin"))) throw new ApiError(403, "ORIGIN_DENIED", "Origin không được phép truy cập API.");
    request.libraryActor = await auth.me(sessionCookie(request));
    if (!request.libraryActor) throw new ApiError(401, "UNAUTHORIZED", "Bạn cần đăng nhập.");
    next();
  });
  const actor = req => req.libraryActor, id = req => positiveId(req.params.novelId);
  router.get("/library/bookshelves", async (req, res) => res.json(await service.list(actor(req), paging(req.query, true), true)));
  router.get("/library/bookshelves/:novelId", async (req, res) => res.json({ data: await service.shelf(actor(req), id(req)) }));
  router.put("/library/bookshelves/:novelId", async (req, res) => res.json({ data: await service.save(actor(req), id(req), parse(inputs.save, req.body)) }));
  router.patch("/library/bookshelves/:novelId", async (req, res) => res.json({ data: await service.save(actor(req), id(req), parse(inputs.status, req.body), true) }));
  router.delete("/library/bookshelves/:novelId", async (req, res) => { parse(inputs.empty, req.body); res.json({ data: await service.removeShelf(actor(req), id(req)) }); });
  router.get("/reading/history", async (req, res) => res.json(await service.list(actor(req), paging(req.query), false)));
  router.delete("/reading/history", async (req, res) => { parse(inputs.empty, req.body); res.json({ data: await service.clear(actor(req)) }); });
  router.get("/reading/progress/:novelId", async (req, res) => res.json({ data: await service.progress(actor(req), id(req)) }));
  router.put("/reading/progress/:novelId", async (req, res) => res.json({ data: await service.writeProgress(actor(req), id(req), parse(inputs.progress, req.body)) }));
  router.delete("/reading/progress/:novelId", async (req, res) => res.json({ data: await service.removeProgress(actor(req), id(req), parse(inputs.remove, req.body)) }));
  return router;
}

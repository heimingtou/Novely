import { Router } from "express";
import { createAuthRepository } from "../auth/auth.repository.js";
import { createAuthService } from "../auth/auth.service.js";
import { createSessionTokens } from "../auth/token.js";
import { sessionCookie } from "../auth/session.js";
import { createUsersRepository } from "./users.repository.js";
import { createUsersService } from "./users.service.js";
import { createUsersWriteService } from "./users-write.service.js";
import { readProfileInput } from "./profile-input.js";
import { ApiError } from "../../shared/errors/api-error.js";

export function createUsersRouter({ getClient, config = {}, avatarStorage, logger } = {}) {
  const router = Router();
  const service = createUsersService({
    repository: createUsersRepository({ getClient }),
    forumEnabled: Boolean(config.forumEnabled),
  });
  const auth = createAuthService({ repository: createAuthRepository({ getClient }),
    tokens: createSessionTokens({ secret: config.authSecret }) });
  const write = createUsersWriteService({ getClient, avatarStorage, logger });
  router.use((_request, response, next) => { response.set("Cache-Control", "no-store"); next(); });
  async function actorFor(request) {
    if (!config.corsOrigins?.includes(request.get("Origin"))) {
      throw new ApiError(403, "ORIGIN_DENIED", "Origin không được phép truy cập API.");
    }
    const actor = await auth.me(sessionCookie(request));
    if (!actor) throw new ApiError(401, "UNAUTHORIZED", "Bạn cần đăng nhập để thực hiện thao tác này.");
    return actor;
  }
  router.put("/me/profile", async (request, response) => {
    const actor = await actorFor(request);
    response.json({ data: await write.updateProfile(actor, await readProfileInput(request)) });
  });
  router.post("/:id/follow-toggle", async (request, response) => {
    response.json({ data: await write.toggleFollow(await actorFor(request), request.params.id) });
  });
  router.get("/:idOrUsername/profile", async (request, response) => {
    const viewer = await auth.me(sessionCookie(request));
    // No query/body/header can supply a viewer ID; only the BE03.2 verified DB user.
    response.json({ data: await service.profilePage(request.params.idOrUsername, viewer) });
  });
  router.get("/:idOrUsername", async (request, response) => {
    // Legacy public endpoint is always guest, even if an owner cookie is present.
    response.json({ data: await service.publicProfile(request.params.idOrUsername) });
  });
  return router;
}

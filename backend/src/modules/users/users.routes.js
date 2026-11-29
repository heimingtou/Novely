import { Router } from "express";
import { createAuthRepository } from "../auth/auth.repository.js";
import { createAuthService } from "../auth/auth.service.js";
import { createSessionTokens } from "../auth/token.js";
import { sessionCookie } from "../auth/session.js";
import { createUsersRepository } from "./users.repository.js";
import { createUsersService } from "./users.service.js";

export function createUsersRouter({ getClient, config = {} } = {}) {
  const router = Router();
  const service = createUsersService({ repository: createUsersRepository({ getClient }) });
  const auth = createAuthService({ repository: createAuthRepository({ getClient }),
    tokens: createSessionTokens({ secret: config.authSecret }) });
  router.use((_request, response, next) => { response.set("Cache-Control", "no-store"); next(); });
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

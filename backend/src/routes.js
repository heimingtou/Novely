import { Router } from "express";
import { createHealthRouter } from "./modules/health/health.routes.js";
import { createAuthRouter } from "./modules/auth/auth.routes.js";
import { createUsersRouter } from "./modules/users/users.routes.js";
import { createNovelReadRouter } from "./modules/novels/novels.routes.js";
import { createWriterRouter } from "./modules/novels/writer.routes.js";
import { createLibraryRouter } from "./modules/library/library.routes.js";
import { createSocialRouter } from "./modules/social/social.routes.js";
import { createForumRouter } from "./modules/forum/forum.routes.js";
import { createNotificationsRouter } from "./modules/notifications/notifications.routes.js";
import { createAdminRouter } from "./modules/admin/admin.routes.js";

export function createApiRouter(dependencies = {}) {
  const router = Router();
  const social = createSocialRouter(dependencies);
  router.use((req,res,next)=>/^\/(?:novels|chapters)\/[^/]+\/(?:likes|comments|reviews|views)(?:\/|$)/.test(req.path)||/^\/comments\//.test(req.path)?social(req,res,next):next());
  router.use("/health", createHealthRouter(dependencies));
  router.use("/auth", createAuthRouter(dependencies));
  router.use("/users", createUsersRouter(dependencies));
  router.use(createNovelReadRouter(dependencies));
  router.use("/writer",createWriterRouter(dependencies));
  router.use("/forum", createForumRouter(dependencies));
  router.use("/notifications", createNotificationsRouter(dependencies));
  router.use("/admin", createAdminRouter(dependencies));
  // Mount on a path guard so unrelated public routes retain their guest behavior.
  const library = createLibraryRouter(dependencies);
  router.use((request, response, next) => /^\/(library|reading)(\/|$)/.test(request.path) ? library(request, response, next) : next());
  return router;
}

export const apiRouter = createApiRouter();

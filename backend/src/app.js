import express from "express";
import { loadConfig } from "./config/env.js";
import { createCorsMiddleware } from "./middlewares/cors.js";
import { createErrorHandler } from "./middlewares/error-handler.js";
import { notFound } from "./middlewares/not-found.js";
import { createApiRouter } from "./routes.js";
import { configureJsonSerialization } from "./shared/http/json.js";
import { createSupabaseAvatarStorage } from "./modules/users/supabase-avatar-storage.js";
import { createSupabaseCoverStorage } from "./modules/novels/cover-storage.js";

// Creating the app never opens a port or connects to a database.
export function createApp({ config = loadConfig(), logger = console, getClient, readinessTimeoutMs, avatarStorage, coverStorage, google } = {}) {
  const app = express();
  configureJsonSerialization(app);
  app.disable("x-powered-by");
  app.use(createCorsMiddleware(config.corsOrigins));
  // Default closed even when createApp is supplied an incomplete config.
  // CORS is not an ingress boundary. Liveness/readiness remain available.
  app.use((request, response, next) => {
    if (config.databaseProfile !== 'supabase-social-production'
      || config.businessIngress === 'pilot'
      || (['GET','HEAD'].includes(request.method) && /^\/api\/v1\/health(?:\/ready)?\/?$/i.test(request.path))) return next();
    response.set('Cache-Control','no-store');
    return response.status(503).json({error:{code:'PRODUCTION_INGRESS_CLOSED',message:'Dịch vụ đang được kiểm tra trước khi mở truy cập.'}});
  });
  const jsonBody = express.json({ limit: "100kb" });
  app.use((request, response, next) => {
    // Profile PUT owns bounded JSON/multipart parsing AFTER authentication/Origin.
    if (request.method === "PUT" && /^\/api\/v1\/users\/me\/profile\/?$/i.test(request.path)) return next();
    // Novel/Chapter writes authenticate first, then use their bounded native parser.
    if (["POST","PUT"].includes(request.method) && /^\/api\/v1\/writer\/novels(?:\/[^/]+(?:\/chapters(?:\/[^/]+)?)?)?\/?$/i.test(request.path)) return next();
    return jsonBody(request, response, next);
  });
  const storage = avatarStorage ?? createSupabaseAvatarStorage(config.avatarStorage);
  const covers = coverStorage ?? createSupabaseCoverStorage(config.coverStorage);
  app.use("/api/v1", createApiRouter({ getClient, readinessTimeoutMs, config, avatarStorage: storage, coverStorage:covers, logger, google }));
  app.use(notFound);
  app.use(createErrorHandler(logger));
  return app;
}
